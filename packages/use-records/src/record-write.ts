import type { StateCapability, TransactionProof } from "agent-cli-kernel";
import type { Host } from "./host.ts";
import { errorCode, recordLog, recordPath } from "./record-log.ts";
import { repairs } from "./report-prepare-shared.ts";
import type { SwitchState } from "./report-switch-pending.ts";
import { transactionRefusal } from "./transaction-refusal.ts";
import type { UseRecord } from "./use-record.ts";
import {
  formatUseRecord,
  parseUseRecord,
  recordMaxBytes,
} from "./use-record.ts";

type RecordWriteEffect = "record.write";

type RecordProof = TransactionProof<RecordWriteEffect>;

const recordRefusals = {
  held: { causeCode: "DOMAIN_REPORT_HELD", repair: repairs.held },
  unresolved: {
    causeCode: "DOMAIN_REPORT_UNRESOLVED",
    repair: repairs.unresolved,
  },
  unavailable: {
    causeCode: "DOMAIN_REPORT_STATE_UNAVAILABLE",
    repair: repairs.unavailable,
  },
} as const;

type RecordRefused = {
  readonly kind: "refused";
  readonly causeCode:
    | "DOMAIN_REPORT_HELD"
    | "DOMAIN_REPORT_UNRESOLVED"
    | "DOMAIN_REPORT_STATE_UNAVAILABLE";
  readonly message: string;
};

type RecordUnconfirmed = {
  readonly kind: "unconfirmed";
  readonly message: string;
  readonly proof: RecordProof;
};

type RecordWriteOutcome =
  | RecordRefused
  | RecordUnconfirmed
  | {
      readonly kind: "write-failed";
      readonly message: string;
      readonly proof: RecordProof;
    }
  | {
      readonly kind: "written";
      readonly path: string;
      readonly warning: string | null;
      readonly proof: RecordProof;
    };

type RecordSkipOutcome =
  | RecordRefused
  | RecordUnconfirmed
  | { readonly kind: "skipped"; readonly proof: RecordProof };

type RecordTarget = {
  readonly identity: string;
  readonly skill: string;
  readonly folder: string;
  readonly name: string;
};

function recordKey(target: Pick<RecordTarget, "skill" | "name">): string {
  return `records/${target.skill}/${target.name}`;
}

function declaration(target: RecordTarget) {
  return {
    command: target.identity,
    scope: {
      resources: [
        {
          resource: "use-record",
          key: recordKey(target),
        },
      ],
    },
    facts: { folder: target.folder, name: target.name },
  } as const;
}

function refused(kind: Parameters<typeof transactionRefusal>[0]) {
  const refusal = transactionRefusal(kind, recordRefusals);
  return {
    kind: "refused",
    causeCode: refusal.causeCode,
    message: `No record was added (${kind}). Repair: ${refusal.repair}`,
  } as const satisfies RecordRefused;
}

function unconfirmed(path: string, proof: RecordProof): RecordUnconfirmed {
  return {
    kind: "unconfirmed",
    message: `Could not confirm the record ${path}. Repair: ${repairs.unconfirmed}`,
    proof,
  };
}

function recordReadsBack(
  files: Host["files"],
  path: string,
  text: string,
): boolean {
  try {
    const read = files.readCapped(path, recordMaxBytes);
    return read.kind === "text" && read.text === text;
  } catch {
    return false;
  }
}

function recordAbsent(files: Host["files"], path: string): boolean {
  try {
    files.readCapped(path, recordMaxBytes);
    return false;
  } catch (error) {
    const code = errorCode(error);
    return code === "ENOENT" || code === "ENOTDIR";
  }
}

export async function writeRecord(
  state: SwitchState,
  contextState: StateCapability<RecordWriteEffect>,
  target: RecordTarget,
  record: UseRecord,
  host: Pick<Host, "files">,
): Promise<RecordWriteOutcome> {
  const path = recordPath(target.folder, target.name);
  const text = formatUseRecord(record);
  let appended: ReturnType<ReturnType<typeof recordLog>["append"]> | undefined;
  const outcome = await state.transaction(
    contextState,
    declaration(target),
    async (transaction) => {
      await transaction.record(
        "record.write",
        () => {
          appended = recordLog({
            root: target.folder,
            format: formatUseRecord,
            parse: parseUseRecord,
            maxBytes: recordMaxBytes,
            files: host.files,
          }).append(record, target.name);
          return Promise.resolve();
        },
        () =>
          Promise.resolve(
            appended !== undefined &&
              (appended.kind === "failed"
                ? recordAbsent(host.files, path)
                : recordReadsBack(host.files, appended.path, text)),
          ),
      );
    },
  );
  if (outcome.kind !== "ran") return refused(outcome.kind);
  if (appended === undefined || outcome.proof.transactionState !== "completed")
    return unconfirmed(path, outcome.proof);
  if (appended.kind === "failed")
    return {
      kind: "write-failed",
      message: `Could not write a record in ${target.folder} (${appended.detail}); no record was added. Repair: ${repairs.write}`,
      proof: outcome.proof,
    };
  return {
    kind: "written",
    path: appended.path,
    warning:
      appended.kind === "appended-unconfirmed"
        ? `Directory sync failed (${appended.detail}); durability was not confirmed. Do not retry report add.`
        : null,
    proof: outcome.proof,
  };
}

export async function skipRecord(
  state: SwitchState,
  contextState: StateCapability<RecordWriteEffect>,
  target: RecordTarget,
): Promise<RecordSkipOutcome> {
  const outcome = await state.transaction(
    contextState,
    declaration(target),
    async (transaction) => {
      await transaction.notNeeded({
        effect: "record.write",
        reason: "recording is off",
      });
    },
  );
  if (outcome.kind !== "ran") return refused(outcome.kind);
  if (outcome.proof.transactionState !== "unchanged")
    return unconfirmed(recordPath(target.folder, target.name), outcome.proof);
  return { kind: "skipped", proof: outcome.proof };
}
