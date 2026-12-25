import * as vscode from "vscode";
import { searchPullRequests, type PullRequestSummary } from "./github";

type Node =
  | { kind: "group"; label: string; query: string }
  | { kind: "pr"; pr: PullRequestSummary }
  | { kind: "message"; label: string; command?: vscode.Command };

const GROUPS = [
  { label: "Waiting for your review", query: "review-requested:@me" },
  { label: "Yours", query: "author:@me" },
];

/** PRs that need you, one click from a review. */
export class PullRequestsView implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  refresh(): void {
    this.changed.fire();
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === "group") {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Expanded);
      item.contextValue = "group";
      return item;
    }
    if (node.kind === "message") {
      const item = new vscode.TreeItem(node.label);
      item.command = node.command;
      return item;
    }
    const item = new vscode.TreeItem(node.pr.title);
    item.description = `${node.pr.repo}#${node.pr.number}`;
    item.tooltip = `${node.pr.title}\n${node.pr.url}`;
    item.iconPath = new vscode.ThemeIcon("git-pull-request");
    item.command = {
      command: "prReviewHelper.review",
      title: "Review",
      arguments: [node.pr.url],
    };
    return item;
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) return GROUPS.map((group) => ({ kind: "group", ...group }));
    if (node.kind !== "group") return [];
    try {
      const pulls = await searchPullRequests(node.query);
      if (!pulls) {
        return [
          {
            kind: "message",
            label: "Sign in to GitHub to see your pull requests",
            command: { command: "prReviewHelper.signIn", title: "Sign In" },
          },
        ];
      }
      if (pulls.length === 0) return [{ kind: "message", label: "Nothing open" }];
      return pulls.map((pr) => ({ kind: "pr", pr }));
    } catch (error) {
      return [{ kind: "message", label: error instanceof Error ? error.message : String(error) }];
    }
  }
}
