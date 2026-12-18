/** Verifies the types exposed by the built React package's public entry points. @module */

import type { ReactEditorApi, SharedParameters } from "@chulane/rivto-react";
import type { BinaryProvider, ReactEditorExtension } from "@chulane/rivto-react/extensions";
import type { ExampleExtension } from "./provider";

type Equal<Left, Right> =
  (<Item>() => Item extends Left ? 1 : 2) extends <Item>() => Item extends Right ? 1 : 2
    ? true
    : false;

declare const editor: ReactEditorApi;
declare const dynamicId: string;
const { shared } = editor.extensions;

const numbers = shared.values("example.count");
const enabled = shared.values("example.enabled");
const controlClasses = shared.values("edgeless.controlClass");
const installed = editor.extensions.getExtension("example.provider");
const binaryProvider = editor.extensions.getExtension("file")?.fields.provider;

export const numberSnapshotIsExact: Equal<typeof numbers, readonly number[]> = true;
export const booleanSnapshotIsExact: Equal<typeof enabled, readonly boolean[]> = true;
export const controlClassSnapshotIsExact: Equal<typeof controlClasses, readonly string[]> = true;
export const installedTypeIsExact: Equal<typeof installed, ExampleExtension | undefined> = true;
export const builtInProviderIsExact: Equal<typeof binaryProvider, BinaryProvider | undefined> =
  true;
export const declaredTypeIsExact: Equal<SharedParameters["example.count"], number> = true;

shared.contribute("example.count", 123)();
shared.contribute("edgeless.controlClass", "example-control")();
shared.subscribe("example.enabled", () => shared.values("example.enabled"))();
const count: number | undefined = installed?.fields.count;
void count;

// @ts-expect-error The package rejects undeclared keys.
shared.values("example.misspelled");
// @ts-expect-error The package rejects undeclared subscription keys.
shared.subscribe("example.misspelled", () => {});
// @ts-expect-error The package rejects undeclared contribution keys.
shared.contribute("example.misspelled", 1);
// @ts-expect-error The declared key determines the contribution's type.
shared.contribute("example.count", true);
// @ts-expect-error The built-in key accepts a string.
shared.contribute("edgeless.controlClass", 1);
// @ts-expect-error Readers borrow readonly values.
numbers.push(123);
// @ts-expect-error Even a declared extension can be absent.
void installed.fields.count;

editor.extensions.install({ id: "example.provider", fields: { count: 1 }, setup: () => {} });
editor.extensions.install({ id: "example.unregistered", setup: () => {} });
editor.extensions.install({ id: dynamicId, setup: () => {} });
// @ts-expect-error The registered ID requires the fields declared by the provider.
editor.extensions.install({ id: "example.provider", setup: () => {} });

export const extension: ReactEditorExtension = {
  id: "example.consumer",
  setup: ({ extensions }) => {
    const snapshot = extensions.shared.values("example.count");
    const provider = extensions.getExtension("example.provider");
    const snapshotIsExact: Equal<typeof snapshot, readonly number[]> = true;
    const providerIsExact: Equal<typeof provider, ExampleExtension | undefined> = true;
    void snapshotIsExact;
    void providerIsExact;
  },
};
