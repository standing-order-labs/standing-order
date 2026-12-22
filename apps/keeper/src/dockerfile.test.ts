// Static checks of the runtime image definition (#167). They catch a
// regression without needing a Docker daemon in the test run.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const dockerfile = readFileSync(join(import.meta.dirname, "..", "Dockerfile"), "utf8").replace(/\r\n/g, "\n");
const runtime = dockerfile.slice(dockerfile.indexOf("AS runtime"));
const instructions = runtime
    .replace(/\\\n\s*/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

const index = (prefix: string) => instructions.findIndex((line) => line.startsWith(prefix));

describe("keeper Dockerfile runtime stage", () => {
    it("drops to the non-root node user before the entrypoint", () => {
        const users = instructions.filter((line) => line.startsWith("USER "));
        assert.deepEqual(users, ["USER node"], "exactly one USER, and it is not root");
        assert.ok(index("USER node") < index("ENTRYPOINT"), "USER comes before ENTRYPOINT");
    });

    it("keeps state on a /data volume owned by the node user", () => {
        assert.ok(instructions.includes('VOLUME ["/data"]'));
        assert.ok(instructions.some((l) => l.startsWith("RUN mkdir -p /data && chown node:node /data")));
        assert.ok(index("RUN mkdir -p /data") < index("VOLUME"), "ownership is set before the volume is declared");
        assert.match(runtime, /KEEPER_STATE_PATH=\/data\/keeper-state\.json/);
    });

    it("writes a heartbeat and checks it with HEALTHCHECK", () => {
        assert.match(runtime, /KEEPER_HEARTBEAT_PATH=\/tmp\/keeper-heartbeat/);
        const check = instructions.find((line) => line.startsWith("HEALTHCHECK"));
        assert.ok(check, "a HEALTHCHECK is declared");
        assert.match(check, /CMD \["node", "dist\/healthcheck\.js"\]/);
        assert.match(check, /--start-period=/);
    });
});
