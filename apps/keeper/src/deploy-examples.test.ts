// Guards for the deployment examples (#168, #169, #170). The files are
// validated by their own tools (`docker compose config`, `kubectl apply
// --dry-run`, actionlint); these checks pin the settings that matter for
// safety, so an edit can't silently drop them. No YAML parser dependency:
// the files are matched line by line.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const keeperDir = join(import.meta.dirname, "..");
const read = (...parts: string[]) => readFileSync(join(keeperDir, ...parts), "utf8").replace(/\r\n/g, "\n");
const lines = (text: string) =>
    text
        .split("\n")
        .filter((l) => !l.trim().startsWith("#"))
        .join("\n");

const compose = read("docker-compose.example.yml");
const cronjob = read("deploy", "cronjob.yaml");
const workflow = read("..", "..", "docs", "examples", "keeper-schedule.yml");
const readme = read("README.md");

describe("docker-compose.example.yml (#168)", () => {
    const body = lines(compose);

    it("reads configuration from an env file, not from inline values", () => {
        assert.match(body, /env_file:\n\s+- \.env\n/);
        assert.doesNotMatch(body, /KEEPER_SECRET\s*[:=]/, "the secret is never written in the compose file");
    });

    it("keeps the state file on a named volume", () => {
        assert.match(body, /KEEPER_STATE_PATH: \/data\/keeper-state\.json/);
        assert.match(body, /- keeper-state:\/data/);
        assert.match(body, /\nvolumes:\n\s+keeper-state:/, "keeper-state is a top-level named volume");
        assert.match(
            body,
            /condition: service_completed_successfully/,
            "the keeper waits for the volume to be handed to node",
        );
    });

    it("warns to use a testnet-only key", () => {
        assert.match(compose, /TESTNET-ONLY KEY/);
    });

    it("gives a pass time to finish on stop and runs without privileges", () => {
        assert.match(body, /stop_grace_period: 60s/);
        assert.match(body, /read_only: true/);
        assert.match(body, /cap_drop:\n\s+- ALL/);
        assert.match(body, /no-new-privileges:true/);
    });
});

describe("deploy/cronjob.yaml (#169)", () => {
    const body = lines(cronjob);

    it("defines a CronJob running --once, a Secret and a volume claim", () => {
        for (const kind of ["Secret", "ConfigMap", "PersistentVolumeClaim", "CronJob"]) {
            assert.match(body, new RegExp(`\\nkind: ${kind}\\n`), kind);
        }
        assert.match(body, /args: \["--once"\]/);
        assert.match(body, /concurrencyPolicy: Forbid/, "two passes never overlap on the state file");
        assert.match(body, /claimName: standing-order-keeper-state/);
        assert.match(body, /KEEPER_STATE_PATH: "\/data\/keeper-state\.json"/);
        assert.match(body, /mountPath: \/data/);
    });

    it("takes KEEPER_SECRET from the Secret and holds no real key", () => {
        assert.match(body, /name: KEEPER_SECRET\n\s+valueFrom:\n\s+secretKeyRef:/);
        assert.doesNotMatch(cronjob, /\bS[A-Z2-7]{55}\b/, "no Stellar secret seed in the file");
        assert.match(cronjob, /TESTNET-ONLY KEY/);
    });

    it("runs as non-root with a locked-down container and resource limits", () => {
        assert.match(body, /runAsNonRoot: true/);
        assert.match(body, /runAsUser: 1000/);
        assert.match(body, /fsGroup: 1000/);
        assert.match(body, /allowPrivilegeEscalation: false/);
        assert.match(body, /readOnlyRootFilesystem: true/);
        assert.match(body, /drop: \["ALL"\]/);
        assert.match(body, /limits:\n\s+cpu: \S+\n\s+memory: \S+/);
        assert.match(body, /automountServiceAccountToken: false/);
    });
});

describe("docs/examples/keeper-schedule.yml (#170)", () => {
    const body = lines(workflow);

    it("runs the keeper once on a schedule with the key from a repository secret", () => {
        assert.match(body, /schedule:\n\s+- cron: /);
        assert.match(body, /KEEPER_SECRET: \$\{\{ secrets\.KEEPER_SECRET \}\}/);
        assert.match(body, /run: node dist\/index\.js --once/);
        assert.doesNotMatch(body, /echo .*KEEPER_SECRET|set -x/, "the secret is never printed");
    });

    it("never runs two keepers at once and keeps state between runs", () => {
        assert.match(body, /cancel-in-progress: false/);
        assert.match(body, /actions\/cache\/restore@/);
        assert.match(body, /actions\/cache\/save@/);
    });

    it("explains the limits and asks for a dedicated testnet key", () => {
        assert.match(workflow, /every 5 minutes/);
        assert.match(workflow, /60 days/);
        assert.match(workflow, /No persistent disk/);
        assert.match(workflow, /DEDICATED TESTNET-ONLY KEY/);
    });
});

describe("keeper README links the examples", () => {
    it("links all three", () => {
        assert.match(readme, /\]\(docker-compose\.example\.yml\)/);
        assert.match(readme, /\]\(deploy\/cronjob\.yaml\)/);
        assert.match(readme, /\]\(\.\.\/\.\.\/docs\/examples\/keeper-schedule\.yml\)/);
    });
});
