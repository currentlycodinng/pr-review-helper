import * as vscode from "vscode";
import { chooseAccess, forgetAccess, resolveAccess } from "./access";
import {
  loadPullRequest,
  parsePullRequestInput,
  pullRequestForCurrentBranch,
  workspaceRepo,
  type PullRequestRef,
} from "./github";
import { clearAllFlags, ReviewPanel } from "./panel";
import { PullRequestsView } from "./sidebar";

function workspaceRoot(): string | undefined {
  const active = vscode.window.activeTextEditor?.document.uri;
  const folder = active ? vscode.workspace.getWorkspaceFolder(active) : undefined;
  return (folder ?? vscode.workspace.workspaceFolders?.[0])?.uri.fsPath;
}

async function pickPullRequest(
  root: string | undefined,
  arg: unknown,
): Promise<PullRequestRef | null> {
  const repo = root ? await workspaceRepo(root) : null;
  if (typeof arg === "string") return parsePullRequestInput(arg, repo ?? undefined);

  const current = root ? await pullRequestForCurrentBranch(root).catch(() => null) : null;
  const input = await vscode.window.showInputBox({
    title: "Review Pull Request",
    prompt: repo
      ? `PR link, owner/repo#123, or a number in ${repo.owner}/${repo.repo}`
      : "PR link or owner/repo#123",
    value: current ? `${current.owner}/${current.repo}#${current.number}` : "",
    ignoreFocusOut: true,
    validateInput: (text) =>
      parsePullRequestInput(text, repo ?? undefined) ? null : "Not a pull request link or number.",
  });
  return input ? parsePullRequestInput(input, repo ?? undefined) : null;
}

export function activate(context: vscode.ExtensionContext): void {
  const comments = vscode.comments.createCommentController(
    "prReviewHelper.flags",
    "PR Review Helper",
  );
  context.subscriptions.push(comments);

  const pulls = new PullRequestsView();
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.text = "$(checklist) Review PR";
  status.tooltip = "PR Review Helper: Review Pull Request";
  status.command = "prReviewHelper.review";
  status.show();
  context.subscriptions.push(
    status,
    vscode.window.createTreeView("prReviewHelper.pulls", { treeDataProvider: pulls }),
    vscode.commands.registerCommand("prReviewHelper.refresh", () => pulls.refresh()),
    vscode.commands.registerCommand("prReviewHelper.signIn", async () => {
      await vscode.authentication.getSession("github", ["repo"], { createIfNone: true });
      pulls.refresh();
    }),
    vscode.authentication.onDidChangeSessions((event) => {
      if (event.provider.id === "github") pulls.refresh();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("prReviewHelper.review", async (arg?: unknown) => {
      const root = workspaceRoot();
      const ref = await pickPullRequest(root, arg);
      if (!ref) return;
      const access = await resolveAccess(context);
      if (!access) {
        void vscode.window
          .showWarningMessage(
            "PR Review Helper needs Claude Code or an Anthropic API key to review.",
            "Connect to Claude",
          )
          .then((choice) => {
            if (choice) void vscode.commands.executeCommand("prReviewHelper.connect");
          });
        return;
      }
      const config = vscode.workspace.getConfiguration("prReviewHelper");
      try {
        const pr = await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: `Loading ${ref.owner}/${ref.repo}#${ref.number}…`,
          },
          () => loadPullRequest(ref),
        );
        ReviewPanel.show(pr, {
          extensionUri: context.extensionUri,
          state: context.globalState,
          comments,
          workspaceRoot: root,
          access,
          model: config.get<string>("model") || "claude-sonnet-5-5",
        });
      } catch (error) {
        void vscode.window.showErrorMessage(
          `PR Review Helper: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }),
    vscode.commands.registerCommand("prReviewHelper.clearFlags", clearAllFlags),
    vscode.commands.registerCommand("prReviewHelper.connect", () => chooseAccess(context)),
    vscode.commands.registerCommand("prReviewHelper.disconnect", async () => {
      await forgetAccess(context);
      void vscode.window.showInformationMessage(
        "PR Review Helper: disconnected. The next review asks how to connect.",
      );
    }),
    // vscode://currentlycodinng.pr-review-helper-vscode/review?pr=<link> opens a review from outside VS Code.
    vscode.window.registerUriHandler({
      handleUri(uri) {
        const pr = new URLSearchParams(uri.query).get("pr");
        if (uri.path === "/review" && pr) {
          void vscode.commands.executeCommand("prReviewHelper.review", pr);
        }
      },
    }),
  );
}

export function deactivate(): void {
  clearAllFlags();
}
