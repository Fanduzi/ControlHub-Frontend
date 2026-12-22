import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  InstallerInputError,
  buildCheckedUnixInstallOneLiner,
  buildInstallOneLiner,
  buildInstallerDownloadPayload,
  generateClientPairingCode,
} from "@/lib/agent-bridge-installer";

const VALID_CODE = "CHB-0123456789ABCDEF0123456789ABCDEF";

describe("agent-bridge-installer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fails closed when Web Crypto getRandomValues is unavailable (no Math.random fallback)", () => {
    vi.stubGlobal("crypto", undefined);
    expect(() => generateClientPairingCode()).toThrowError(InstallerInputError);
    try {
      generateClientPairingCode();
    } catch (err) {
      expect(err).toBeInstanceOf(InstallerInputError);
      expect((err as InstallerInputError).code).toBe("crypto_unavailable");
    }
  });

  it("validates canonical HTTP(S) origin, fixed script paths, and strict CHB pairing code format", () => {
    expect(() =>
      buildInstallOneLiner({
        os: "macos",
        origin: 'https://console.example.com"; id #',
        pairCode: VALID_CODE,
      }),
    ).toThrowError(InstallerInputError);

    expect(() =>
      buildInstallOneLiner({
        os: "macos",
        origin: "https://console.example.com/extra-path",
        pairCode: VALID_CODE,
      }),
    ).toThrowError(InstallerInputError);

    expect(() =>
      buildInstallOneLiner({
        os: "linux",
        origin: "https://console.example.com",
        pairCode: "CHB-not-valid",
      }),
    ).toThrowError(InstallerInputError);

    expect(() =>
      buildInstallOneLiner({
        os: "linux",
        origin: "https://console.example.com",
        pairCode: VALID_CODE,
        installInfo: {
          version: "v1.13.0",
          defaultListenAddr: "127.0.0.1:4318",
          githubReleaseBaseUrl: "https://github.com/Fanduzi/ControlHub/releases/download",
          hostedPlatforms: [],
          installScriptPath: "/evil/script.sh",
          installPs1Path: "/agent-bridge/install.ps1",
        },
      }),
    ).toThrowError(InstallerInputError);

    expect(() =>
      buildInstallOneLiner({
        os: "windows",
        origin: "https://console.example.com",
        pairCode: VALID_CODE,
        installInfo: {
          version: "v1.13.0",
          defaultListenAddr: "127.0.0.1:4318",
          githubReleaseBaseUrl: "https://github.com/Fanduzi/ControlHub/releases/download",
          hostedPlatforms: [],
          installScriptPath: "/agent-bridge/install.sh",
          installPs1Path: "/evil/install.ps1",
        },
      }),
    ).toThrowError(InstallerInputError);

    const ps1 = buildInstallerDownloadPayload({
      os: "windows",
      origin: "https://console.example.com",
      pairCode: VALID_CODE,
    });
    expect(ps1.content).toContain(`$env:CONTROLHUB_PAIR_CODE='${VALID_CODE}'`);
    expect(ps1.content).toContain(
      "https://console.example.com/agent-bridge/install.ps1?origin=https%3A%2F%2Fconsole.example.com",
    );
  });

  it("propagates curl failure and empty download without printing success in Unix wrappers", () => {
    const workdir = mkdtempSync(join(tmpdir(), "chb-installer-test-"));
    try {
      const binDir = join(workdir, "bin");
      const curlStub = join(workdir, "curl");
      const scriptPath = join(workdir, "wrapper.sh");

      const linuxPayload = buildInstallerDownloadPayload({
        os: "linux",
        origin: "http://127.0.0.1:8080",
        pairCode: VALID_CODE,
      });
      writeFileSync(scriptPath, linuxPayload.content, "utf8");

      // Case 1: curl fails with exit code 22 and writes 0 bytes.
      writeFileSync(curlStub, "#!/bin/sh\nexit 22\n", "utf8");
      chmodSync(curlStub, 0o755);

      let failedStatus = 0;
      let failedStdout = "";
      try {
        execFileSync("/bin/sh", [scriptPath], {
          env: {
            PATH: `${workdir}:${binDir}:/usr/bin:/bin`,
          },
          encoding: "utf8",
        });
      } catch (err) {
        const execErr = err as { status?: number; stdout?: string };
        failedStatus = execErr.status ?? 0;
        failedStdout = String(execErr.stdout ?? "");
      }
      expect(failedStatus).toBe(22);
      expect(failedStdout).not.toContain("Done!");

      // Case 2: curl exits 0 but writes an empty file.
      writeFileSync(
        curlStub,
        '#!/bin/sh\nwhile [ $# -gt 0 ]; do if [ "$1" = "-o" ]; then : > "$2"; fi; shift; done\nexit 0\n',
        "utf8",
      );
      chmodSync(curlStub, 0o755);

      let emptyStatus = 0;
      let emptyStdout = "";
      try {
        execFileSync("/bin/sh", [scriptPath], {
          env: {
            PATH: `${workdir}:/usr/bin:/bin`,
          },
          encoding: "utf8",
        });
      } catch (err) {
        const execErr = err as { status?: number; stdout?: string };
        emptyStatus = execErr.status ?? 0;
        emptyStdout = String(execErr.stdout ?? "");
      }
      expect(emptyStatus).toBe(1);
      expect(emptyStdout).not.toContain("Done!");

      // Case 3: unpaired checked Unix one-liner also propagates curl status 22 (never masks as 0)
      writeFileSync(curlStub, "#!/bin/sh\nexit 22\n", "utf8");
      chmodSync(curlStub, 0o755);
      const oneLiner = buildCheckedUnixInstallOneLiner(
        "http://127.0.0.1:8080/agent-bridge/install.sh",
      );
      let oneLinerStatus = 0;
      try {
        execFileSync("/bin/sh", ["-c", oneLiner], {
          env: {
            PATH: `${workdir}:/usr/bin:/bin`,
          },
          encoding: "utf8",
        });
      } catch (err) {
        oneLinerStatus = (err as { status?: number }).status ?? 0;
      }
      expect(oneLinerStatus).toBe(22);
    } finally {
      rmSync(workdir, { recursive: true, force: true });
    }
  });
});
