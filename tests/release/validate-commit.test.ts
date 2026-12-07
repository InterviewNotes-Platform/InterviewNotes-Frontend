import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../..");

describe("release validation scripts", () => {
  it("uses a mktemp template whose Xs are the template suffix, as macOS requires", () => {
    const script = readFileSync(join(root, "scripts/validate-commit.sh"), "utf8");
    const template = script.split("\n").find((line) => line.includes("validate-frontend-${sha:0:12}"));

    expect(template).toContain(".XXXXXX");
    expect(template).not.toMatch(/X{6}[^"]/);
  });

  it("does not restart release CI for pull-request metadata edits", () => {
    const workflow = readFileSync(join(root, ".github/workflows/frontend-ci.yml"), "utf8");

    expect(workflow).not.toContain("edited");
    expect(workflow).toContain("close and reopen it so the release run starts");
    expect(workflow).toMatch(/pull_request:\n\s+branches: \[main\]/);
  });
});
