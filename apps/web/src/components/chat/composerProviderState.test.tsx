import { describe, expect, it } from "vite-plus/test";
import type { ProviderOptionDescriptor, ProviderOptionSelection } from "@t3tools/contracts/model";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { getComposerProviderState, getComposerReasoningStep } from "./composerProviderState";
import type { ReasoningTraitTarget } from "./TraitsPicker";

const PROVIDER: ProviderDriverKind = ProviderDriverKind.make("codex");
const MODEL = "test-model";

function selectDescriptor(
  id: string,
  options: ReadonlyArray<{ id: string; label: string; isDefault?: boolean }>,
  promptInjectedValues?: ReadonlyArray<string>,
): Extract<ProviderOptionDescriptor, { type: "select" }> {
  const defaultId = options.find((option) => option.isDefault)?.id;
  return {
    id,
    label: id,
    type: "select",
    options: [...options],
    ...(defaultId ? { currentValue: defaultId } : {}),
    ...(promptInjectedValues && promptInjectedValues.length > 0
      ? { promptInjectedValues: [...promptInjectedValues] }
      : {}),
  };
}

function booleanDescriptor(
  id: string,
  currentValue?: boolean,
): Extract<ProviderOptionDescriptor, { type: "boolean" }> {
  return {
    id,
    label: id,
    type: "boolean",
    ...(typeof currentValue === "boolean" ? { currentValue } : {}),
  };
}

function modelWith(
  descriptors: ReadonlyArray<ProviderOptionDescriptor>,
): ReadonlyArray<ServerProviderModel> {
  return [
    { slug: MODEL, name: MODEL, isCustom: false, capabilities: { optionDescriptors: descriptors } },
  ];
}

function selections(
  ...entries: Array<[string, string | boolean]>
): ReadonlyArray<ProviderOptionSelection> {
  return entries.map(([id, value]) => ({ id, value }));
}

describe("getComposerProviderState", () => {
  it("uses descriptor defaults for display without dispatching them as overrides", () => {
    const state = getComposerProviderState({
      provider: PROVIDER,
      model: MODEL,
      models: modelWith([
        selectDescriptor("effort", [
          { id: "low", label: "Low" },
          { id: "high", label: "High", isDefault: true },
        ]),
      ]),
      modelOptions: undefined,
    });

    expect(state).toEqual({
      provider: PROVIDER,
      promptEffort: "high",
      modelOptionsForDispatch: undefined,
    });
  });

  it("preserves selections that match defaults so deepMerge can overwrite prior state", () => {
    const state = getComposerProviderState({
      provider: PROVIDER,
      model: MODEL,
      models: modelWith([
        selectDescriptor("effort", [{ id: "high", label: "High", isDefault: true }]),
        booleanDescriptor("fastMode"),
      ]),
      modelOptions: selections(["effort", "high"], ["fastMode", false]),
    });

    expect(state.modelOptionsForDispatch).toEqual(
      selections(["effort", "high"], ["fastMode", false]),
    );
  });

  it("drops selections for descriptors the model does not declare", () => {
    const state = getComposerProviderState({
      provider: PROVIDER,
      model: MODEL,
      models: modelWith([booleanDescriptor("thinking")]),
      modelOptions: selections(["effort", "max"], ["thinking", false]),
    });

    expect(state).toEqual({
      provider: PROVIDER,
      promptEffort: null,
      modelOptionsForDispatch: selections(["thinking", false]),
    });
  });

  it.each([
    {
      driver: "opencode",
      model: "opencode/kimi-k3",
      catalogModel: "opencode/big-pickle",
      options: selections(["variant", "max"], ["agent", "build"]),
    },
  ])(
    "preserves explicit $driver options when the selected model is absent from the catalog",
    ({ driver, model, catalogModel, options }) => {
      const state = getComposerProviderState({
        provider: ProviderDriverKind.make(driver),
        model,
        models: [{ slug: catalogModel, name: catalogModel, isCustom: false, capabilities: {} }],
        modelOptions: options,
      });

      expect(state.modelOptionsForDispatch).toEqual(options);
    },
  );

  it("defaults fastMode to false when the provider reports true but the user has not selected it", () => {
    const state = getComposerProviderState({
      provider: ProviderDriverKind.make("cursor"),
      model: MODEL,
      models: modelWith([booleanDescriptor("fastMode", true)]),
      modelOptions: undefined,
    });

    expect(state.modelOptionsForDispatch).toEqual(selections(["fastMode", false]));
  });
});

describe("getComposerReasoningStep", () => {
  const LEVELS = [
    { id: "low", label: "Low" },
    { id: "medium", label: "Medium", isDefault: true },
    { id: "high", label: "High" },
    { id: "persistent", label: "Persistent" },
  ];
  const INSTANCE = ProviderInstanceId.make("codex");

  type StepInput = Parameters<typeof getComposerReasoningStep>[0];
  function step(
    input: Partial<Omit<StepInput, "direction" | "level">>,
    target: ReasoningTraitTarget = { direction: 1 },
  ) {
    return getComposerReasoningStep({
      provider: PROVIDER,
      instanceId: INSTANCE,
      model: MODEL,
      models: modelWith([selectDescriptor("reasoningEffort", LEVELS)]),
      modelOptions: undefined,
      prompt: "Fix the bug",
      cursor: 0,
      ...input,
      ...target,
    });
  }

  it("walks low to high whatever the listed order, stops at both ends and keeps the other traits", () => {
    const models = modelWith([
      selectDescriptor("contextWindow", [
        { id: "200k", label: "200k", isDefault: true },
        { id: "1m", label: "1M" },
      ]),
      // ACP agents may list levels high to low.
      selectDescriptor("reasoningEffort", LEVELS.toReversed()),
    ]);
    for (const [from, direction, to] of [
      ["low", 1, "medium"],
      ["high", 1, "persistent"],
      ["high", -1, "medium"],
    ] as const) {
      expect(
        step(
          {
            models,
            modelOptions: selections(["contextWindow", "1m"], ["reasoningEffort", from]),
          },
          { direction },
        ),
        `${from} by ${direction}`,
      ).toStrictEqual({
        status: "changed",
        prompt: "Fix the bug",
        cursor: 0,
        modelOptions: selections(["contextWindow", "1m"], ["reasoningEffort", to]),
      });
    }
    for (const [from, direction] of [
      ["low", -1],
      ["persistent", 1],
    ] as const) {
      expect(
        step({ models, modelOptions: selections(["reasoningEffort", from]) }, { direction }),
        `${from} by ${direction}`,
      ).toStrictEqual({ status: "limit" });
    }
  });

  it("turns a model's thinking switch on and off", () => {
    const models = modelWith([booleanDescriptor("thinking", false)]);
    expect(step({ models }, { direction: 1 })).toMatchObject({
      status: "changed",
      modelOptions: selections(["thinking", true]),
    });
    expect(step({ models }, { direction: -1 })).toStrictEqual({ status: "limit" });
    expect(step({ models }, { level: "low" })).toStrictEqual({ status: "missing" });
  });

  it("goes straight to a level, unless the model lacks it or Ultrathink owns it", () => {
    const models = modelWith([selectDescriptor("effort", LEVELS, ["ultrathink"])]);
    const modelOptions = selections(["effort", "low"]);
    expect(step({ models, modelOptions }, { level: "high" })).toMatchObject({
      status: "changed",
      modelOptions: selections(["effort", "high"]),
    });
    expect(step({ models, modelOptions }, { level: "xhigh" })).toStrictEqual({ status: "missing" });
    expect(
      step(
        { models, modelOptions, prompt: "Ultrathink: fix the bug", cursor: 15 },
        { level: "high" },
      ),
    ).toMatchObject({ status: "changed", prompt: "fix the bug", cursor: 3 });
    expect(
      step({ models, modelOptions, prompt: "Please ultrathink about this" }, { level: "high" }),
    ).toStrictEqual({ status: "locked" });
  });
});
