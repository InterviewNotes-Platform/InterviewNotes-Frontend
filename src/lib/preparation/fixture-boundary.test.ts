import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The preparation fixture is test and harness data only: no page and no component may import it, so a wrong
 * shape can never reach a learner and the screens can never silently ship synthetic numbers. Tests themselves
 * are excepted — they are exactly where the fixture belongs.
 */

function* walk(dir: string): Generator<string> {
   for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) {
         yield* walk(path);
      } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) {
         yield path;
      }
   }
}

describe("the preparation fixture boundary", () => {
   it("no file under src/app or src/components imports the fixture, tests excepted", () => {
      const offenders: string[] = [];
      for (const root of ["src/app", "src/components"]) {
         for (const path of walk(join(process.cwd(), root))) {
            const source = readFileSync(path, "utf8");
            if (/from\s+["']@\/lib\/preparation\/fixture["']/.test(source) || /from\s+["'][^"']*lib\/preparation\/fixture["']/.test(source)) offenders.push(path);
         }
      }
      expect(offenders).toEqual([]);
   });
});
