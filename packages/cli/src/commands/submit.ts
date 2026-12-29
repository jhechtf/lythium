import { outro } from '@clack/prompts';
import { program } from 'commander';
import pc from 'picocolors';
import { fetch as undiciFetch } from 'undici';
import { resolveAuth } from '../auth-token.ts';
import { currentBranch, getRemoteUrl, parseOwnerRepo, push } from '../git.ts';
import { appAccess, githubApi } from '../providers/github.ts';
import {
  landingPR,
  openBrowser,
  reviewOrigin,
  reviewUrl,
  type SubmittedPR,
  shouldOpen,
} from '../review-link.ts';
import { buildStackSection, getStack, stripStackSection } from '../stack.ts';
import { LyError, type LyStore, load, save } from '../store.ts';

interface GithubPRResponse {
  number: number;
  html_url: string;
  body?: string;
}

class GithubApiError extends Error {
  constructor(
    readonly status: number,
    text: string,
  ) {
    super(`GitHub API error ${status}: ${text}`);
  }
}

async function githubRequest(
  method: string,
  path: string,
  token: string,
  body?: object,
): Promise<unknown> {
  const res = await undiciFetch(`${githubApi()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'lythium-cli',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    throw new GithubApiError(res.status, await res.text());
  }

  return res.json();
}

program
  .command('submit')
  .description('Push branches and create/update GitHub PRs')
  .option('--stack', 'submit the entire stack, not just the current branch')
  .option('--draft', 'create PRs as drafts')
  .option('--title <title>', 'PR title (single branch only)')
  .option('--body <body>', 'PR body / description')
  .option('--no-open', "don't open the review page in a browser")
  .action(
    async (opts: {
      stack?: boolean;
      draft?: boolean;
      title?: string;
      body?: string;
      open: boolean;
    }) => {
      let store: LyStore;
      try {
        store = load();
      } catch (e) {
        console.error(pc.red(e instanceof LyError ? e.message : String(e)));
        process.exit(1);
      }

      let token: string;
      let credentialKind: 'pat' | 'device';
      try {
        const auth = await resolveAuth();
        token = auth.token;
        credentialKind = auth.credential.kind;
      } catch (e) {
        console.error(pc.red(e instanceof LyError ? e.message : String(e)));
        process.exit(1);
      }

      let remoteUrl: string;
      let owner: string;
      let repo: string;
      try {
        remoteUrl = getRemoteUrl();
        ({ owner, repo } = parseOwnerRepo(remoteUrl));
      } catch (e) {
        console.error(pc.red((e as Error).message));
        process.exit(1);
      }

      const branch = currentBranch();

      if (branch === store.trunk) {
        console.error(
          pc.red('Cannot submit trunk. Switch to a stacked branch first.'),
        );
        process.exit(1);
      }

      if (!store.branches[branch]) {
        console.error(
          pc.red(
            `Branch ${pc.bold(branch)} is not tracked. Run \`ly track\` to add it.`,
          ),
        );
        process.exit(1);
      }

      // Determine which branches to submit (bottom-up order)
      const branches = opts.stack
        ? getStack(store, branch).filter((b) => b !== store.trunk)
        : [branch];

      console.log(
        pc.dim(
          `Submitting ${branches.length} branch(es) to ${owner}/${repo}...`,
        ),
      );

      // Check API access before pushing, so a missing App install can't leave
      // branches pushed without their PRs.
      const noAccess = () => {
        console.error(
          pc.red(
            `Lythium can't access ${owner}/${repo} on GitHub. Install the Lythium GitHub App on it\n` +
              '(or grant it access to this repository), or log in with `ly auth login --with-token`.',
          ),
        );
        process.exit(1);
      };
      try {
        if (credentialKind === 'device') {
          // A device token can read any public repo, so check the App itself.
          const access = await appAccess(token, owner, repo);
          if (access === 'not_installed') noAccess();
          if (access === 'no_pr_permission') {
            console.error(
              pc.red(
                `The Lythium GitHub App installed on ${owner} can't open pull requests.\n` +
                  'Ask an owner to accept its updated permissions, or log in with `ly auth login --with-token`.',
              ),
            );
            process.exit(1);
          }
        } else {
          await githubRequest('GET', `/repos/${owner}/${repo}`, token);
        }
      } catch (e) {
        if (e instanceof GithubApiError && e.status === 404) noAccess();
        console.error(pc.red((e as Error).message));
        process.exit(1);
      }

      // Phase 1: push + create/update all PRs so every PR number is known before
      // we build stack sections. Track the base body (user content, no stack section)
      // for each branch so we can compose the final body in phase 2.
      const baseBodies = new Map<string, string>();
      // Branches whose PR this submit opened, for where the review link lands.
      const created = new Set<string>();

      for (const b of branches) {
        const meta = store.branches[b];
        const base = meta.parent;

        // Push the branch
        process.stdout.write(pc.dim(`  pushing ${b}... `));
        try {
          push(b, true);
          process.stdout.write(pc.green('✓\n'));
        } catch (e) {
          process.stdout.write(pc.red('✗\n'));
          console.error(
            pc.red(`  Failed to push ${b}: ${(e as Error).message}`),
          );
          process.exit(1);
        }

        // Check if PR already exists
        let existing: GithubPRResponse[];
        try {
          existing = (await githubRequest(
            'GET',
            `/repos/${owner}/${repo}/pulls?head=${owner}:${encodeURIComponent(b)}&state=open`,
            token,
          )) as GithubPRResponse[];
        } catch (e) {
          console.error(
            pc.red(
              `  Failed to list PRs for ${pc.bold(b)}: ${(e as Error).message}`,
            ),
          );
          process.exit(1);
        }

        if (existing?.length > 0) {
          // Update existing PR
          const pr = existing?.[0];
          try {
            await githubRequest(
              'PATCH',
              `/repos/${owner}/${repo}/pulls/${pr.number}`,
              token,
              {
                base,
                ...(opts.title && branches.length === 1
                  ? { title: opts.title }
                  : {}),
              },
            );
          } catch (e) {
            console.error(
              pc.red(
                `  Failed to update PR #${pr.number} for ${pc.bold(b)}: ${(e as Error).message}`,
              ),
            );
            process.exit(1);
          }
          meta.prNumber = pr.number;
          meta.prUrl = pr.html_url;
          // Strip any old stack section so phase 2 can rewrite it cleanly
          baseBodies.set(b, stripStackSection(opts.body ?? pr.body ?? ''));
          console.log(pc.dim(`  updated PR #${pr.number}: ${pr.html_url}`));
        } else {
          // Create new PR
          const title = opts.title && branches.length === 1 ? opts.title : b;
          let pr: GithubPRResponse;
          try {
            pr = (await githubRequest(
              'POST',
              `/repos/${owner}/${repo}/pulls`,
              token,
              {
                title,
                head: b,
                base,
                body: opts.body ?? '',
                draft: opts.draft ?? false,
              },
            )) as GithubPRResponse;
          } catch (e) {
            console.error(
              pc.red(
                `  Failed to create PR for ${pc.bold(b)}: ${(e as Error).message}`,
              ),
            );
            process.exit(1);
          }
          meta.prNumber = pr.number;
          meta.prUrl = pr.html_url;
          baseBodies.set(b, opts.body ?? '');
          created.add(b);
          console.log(pc.green(`  created PR #${pr.number}: ${pr.html_url}`));
        }

        save(store);
      }

      // Phase 2: now that all PR numbers are known, update each PR body with the
      // stack section so every PR in the batch links to the others.
      console.log(pc.dim('  updating stack sections...'));
      for (const b of branches) {
        const meta = store.branches[b];
        if (!meta.prNumber) continue;

        const base = baseBodies.get(b) ?? '';
        const section = buildStackSection(store, b);
        const fullBody = base ? `${base}\n\n${section}` : section;

        try {
          await githubRequest(
            'PATCH',
            `/repos/${owner}/${repo}/pulls/${meta.prNumber}`,
            token,
            {
              body: fullBody,
            },
          );
        } catch (e) {
          // Non-fatal — the PR exists and is correct, only the stack section failed
          console.error(
            pc.yellow(
              `  Warning: could not update stack section on #${meta.prNumber}: ${(e as Error).message}`,
            ),
          );
        }
      }

      await showReviewLink(
        owner,
        repo,
        branches.flatMap((b) => {
          const prNumber = store.branches[b].prNumber;
          return prNumber
            ? [{ number: prNumber, created: created.has(b) }]
            : [];
        }),
        opts.open,
      );

      outro(pc.green(`Submitted ${branches.length} branch(es)`));
    },
  );

/**
 * Print the Lythium review page for the submitted PRs, and open it when this
 * submit created a PR in an interactive terminal. Nothing here fails the
 * submit: the PRs are already up.
 */
async function showReviewLink(
  owner: string,
  repo: string,
  prs: SubmittedPR[],
  open: boolean,
): Promise<void> {
  const landing = landingPR(prs);
  if (!landing) return;
  const origin = reviewOrigin(process.env);
  if (!origin.ok) {
    console.error(
      pc.yellow(
        '  Warning: LY_REVIEW_URL must be an http(s) origin such as https://example.com (no path, query or credentials); skipping the review link.',
      ),
    );
    return;
  }
  const url = reviewUrl({
    origin: origin.origin,
    owner,
    repo,
    landing: landing.number,
    stack: prs.map((p) => p.number),
  });
  console.log(`\n  Review in Lythium: ${url}`);
  if (
    !shouldOpen({
      created: landing.created,
      open,
      env: process.env,
      interactive: !!process.stdin.isTTY && !!process.stdout.isTTY,
    })
  ) {
    return;
  }
  const failure = await openBrowser(url);
  if (failure) {
    console.error(
      pc.yellow(
        `  Warning: couldn't open a browser (${failure}). Open the link above instead.`,
      ),
    );
  }
}
