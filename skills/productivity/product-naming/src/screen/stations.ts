import { station } from "agent-cli-kernel";
import type { commonCauses } from "agent-cli-kernel";
import { productNamingCauses } from "../causes.ts";

const OK_CAUSE = "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;

const stationDefaults = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;

function makeScreenStations() {
  return [
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.screen",
      causeCode: OK_CAUSE,
      trigger: "All supplied candidate names were screened.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: "product-naming.screen:ok",
    }),
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.screen",
      causeCode: "DOMAIN_PRODUCT_NAMING_NO_CANDIDATES",
      trigger: "No valid lowercase candidate names were supplied.",
      repairAction:
        "Pass at least one --name or an --input file containing valid lowercase candidate names.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Provide at least one lowercase candidate via --name or --input and re-run.",
        },
      },
      independentObservable: "product-naming.screen:no-candidates",
    }),
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.screen",
      causeCode: "DOMAIN_PRODUCT_NAMING_INPUT_UNREADABLE",
      trigger:
        "The path passed to --input could not be read as a regular file.",
      repairAction:
        "Verify the --input file path exists, is readable, and is under 2 MiB.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Check the --input path and file permissions, then retry.",
        },
      },
      independentObservable: "product-naming.screen:input-unreadable",
    }),
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.screen",
      causeCode: "DOMAIN_PRODUCT_NAMING_INPUT_INVALID",
      trigger:
        "The --input file did not match the supported JSON or line format.",
      repairAction:
        "Format --input as a JSON string array, territory-to-array map, prior screen --json output with --retry-recheck, or newline-delimited word list.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Fix the --input format and re-run screen.",
        },
      },
      independentObservable: "product-naming.screen:input-invalid",
    }),
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.screen",
      causeCode: "DOMAIN_PRODUCT_NAMING_GITHUB_UNAUTHENTICATED",
      trigger:
        "More than 30 candidates were submitted without GitHub authentication or --allow-unauthenticated.",
      repairAction:
        "Export GH_TOKEN (or authenticate with gh auth login), or pass --allow-unauthenticated to accept the 60 req/hr limit.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Run product-naming doctor, export GH_TOKEN (or run gh auth login), and retry screen.",
        },
      },
      independentObservable: "product-naming.screen:github-unauthenticated",
    }),
  ] as const;
}

function makeVariantsStations() {
  return [
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.variants",
      causeCode: OK_CAUSE,
      trigger:
        "Candidate npm similar-name variants, hygiene flags, and Metaphone keys were computed.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: "product-naming.variants:ok",
    }),
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.variants",
      causeCode: "DOMAIN_PRODUCT_NAMING_NO_CANDIDATES",
      trigger: "No valid lowercase candidate names were supplied.",
      repairAction: "Pass at least one valid lowercase candidate via --name.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Provide at least one lowercase candidate with --name and re-run.",
        },
      },
      independentObservable: "product-naming.variants:no-candidates",
    }),
  ] as const;
}

function makeDoctorStations() {
  return [
    station(productNamingCauses, {
      ...stationDefaults,
      commandIdentity: "product-naming.doctor",
      causeCode: OK_CAUSE,
      trigger:
        "Preflight environment diagnostics for GitHub auth, man(1), and PATH were inspected.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: "product-naming.doctor:ok",
    }),
  ] as const;
}

export function buildScreenStations(): ReturnType<typeof makeScreenStations> {
  return makeScreenStations();
}

export function buildVariantsStations(): ReturnType<
  typeof makeVariantsStations
> {
  return makeVariantsStations();
}

export function buildDoctorStations(): ReturnType<typeof makeDoctorStations> {
  return makeDoctorStations();
}
