/** Third-party extension and declarations that share a contract with another module. @module */

import type { ReactEditorExtension } from "@chulane/rivto-react";

interface ExampleFields {
  readonly count: number;
}

export interface ExampleExtension extends ReactEditorExtension<ExampleFields> {
  readonly id: "example.provider";
  readonly fields: ExampleFields;
}

declare module "@chulane/rivto-react" {
  interface InstalledExtensions {
    "example.provider": ExampleExtension;
  }

  interface SharedParameters {
    "example.count": number;
    "example.enabled": boolean;
  }
}
