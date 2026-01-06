# Compact Mode Design

## Overview

Add a `--compact` CLI flag that exposes all 26 tools as a single `chrome_devtools` tool with an `action` discriminator, reducing token overhead from ~26 tool schemas to one compact schema.

## Motivation

Based on the [Streamlinear approach](https://blog.fsck.com/2025/12/27/streamlinear/), consolidating multiple MCP tools into a single tool with action discrimination significantly reduces context token usage (from ~19k to ~1k tokens in that case).

## Design Decisions

| Decision         | Choice                                        |
| ---------------- | --------------------------------------------- |
| Action structure | Flat list (26 actions as discriminators)      |
| Schema approach  | Strict per-action with `z.discriminatedUnion` |
| Shared params    | Inline spread composition                     |
| Documentation    | Minimal description + `help` action           |
| Help filtering   | Single comprehensive (no filtering)           |
| CLI flag         | `--compact`                                   |
| Tool name        | `chrome_devtools`                             |
| Handler reuse    | Dispatch to existing handlers                 |
| Category flags   | Dynamically filter schema/description/help    |

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  --compact flag                                             │
│                                                             │
│  ┌─────────────────┐    ┌──────────────────────────────┐   │
│  │ Single tool:    │    │ Discriminated union schema:  │   │
│  │ chrome_devtools │───▶│ action: "click" | "fill" |...│   │
│  └─────────────────┘    └──────────────────────────────┘   │
│           │                                                 │
│           ▼                                                 │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ Dispatcher: routes to existing tool handlers        │   │
│  │ click.handler(), fill.handler(), snapshot.handler() │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

- **Without `--compact` (default):** Behavior unchanged - 26 individual tools registered.
- **With `--compact`:** One `chrome_devtools` tool registered. Actions map 1:1 to existing tools.

## Schema Design

### Shared Parameter Fragments

```typescript
const uidParam = {uid: z.string().describe('Element uid from snapshot')};
const timeoutParam = {
  timeout: z.number().int().optional().describe('Max wait time in ms'),
};
const paginationParams = {
  pageSize: z.number().int().positive().optional(),
  pageIdx: z.number().int().min(0).optional(),
};
const filePathParam = {
  filePath: z.string().optional().describe('Path to save output'),
};
```

### Discriminated Union

```typescript
const CompactSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("click"), ...uidParam, dblClick: z.boolean().optional() }),
  z.object({ action: z.literal("hover"), ...uidParam }),
  z.object({ action: z.literal("fill"), ...uidParam, value: z.string() }),
  z.object({ action: z.literal("take_snapshot"), verbose: z.boolean().optional(), ...filePathParam }),
  z.object({ action: z.literal("navigate_page"), type: z.enum(["url","back","forward","reload"]).optional(), url: z.string().optional(), ...timeoutParam }),
  z.object({ action: z.literal("list_console_messages"), ...paginationParams, types: z.array(...).optional() }),
  // ... all 26 actions
  z.object({ action: z.literal("help") }),
]);
```

## Handler Dispatch

```typescript
import * as inputTools from './input.js';
import * as pagesTools from './pages.js';
// ... other imports

const actionHandlers: Record<string, ToolDefinition> = {
  click: inputTools.click,
  hover: inputTools.hover,
  fill: inputTools.fill,
  // ... all 26 mappings
};

export async function handleCompactTool(
  params: z.infer<typeof CompactSchema>,
  response: Response,
  context: Context,
): Promise<void> {
  if (params.action === 'help') {
    response.appendResponseLine(getHelpText());
    return;
  }

  const tool = actionHandlers[params.action];
  if (!tool) {
    throw new Error(`Unknown action: ${params.action}`);
  }

  await tool.handler({params}, response, context);
}
```

## Tool Description

Minimal description for token efficiency:

```typescript
const COMPACT_DESCRIPTION = `Chrome DevTools browser automation. Use {"action": "help"} for full documentation.

Actions: click, hover, fill, fill_form, drag, press_key, upload_file, handle_dialog,
navigate_page, new_page, list_pages, select_page, close_page, resize_page,
take_snapshot, wait_for, screenshot, evaluate_script,
list_console_messages, get_console_message, list_network_requests, get_network_request,
emulate, performance_start_trace, performance_stop_trace, performance_analyze_insight

Common examples:
{"action": "take_snapshot"} → get page content with element uids
{"action": "click", "uid": "s1_3"} → click element
{"action": "fill", "uid": "s1_5", "value": "hello"} → type into input
{"action": "navigate_page", "url": "https://example.com"} → go to URL
{"action": "help"} → full documentation`;
```

The `help` action returns comprehensive documentation (~80-100 lines) grouped by category.

## Dynamic Category Filtering

When `--compact` is combined with `--no-category-*` flags, the schema, description, and help text are dynamically filtered:

```typescript
export function buildCompactTool(options: {
  categoryEmulation: boolean;
  categoryPerformance: boolean;
  categoryNetwork: boolean;
}): ToolDefinition {
  const enabledTools = tools.filter(tool => {
    if (tool.annotations.category === ToolCategory.EMULATION && !options.categoryEmulation) return false;
    if (tool.annotations.category === ToolCategory.PERFORMANCE && !options.categoryPerformance) return false;
    if (tool.annotations.category === ToolCategory.NETWORK && !options.categoryNetwork) return false;
    return true;
  });

  const schema = buildDiscriminatedUnion(enabledTools);
  const description = buildDescription(enabledTools);
  const helpText = buildHelpText(enabledTools);

  return { name: 'chrome_devtools', description, schema, handler: ... };
}
```

## CLI Integration

### New Option in `src/cli.ts`

```typescript
compact: {
  type: 'boolean',
  default: false,
  describe: 'Expose all tools as a single unified tool for reduced token usage.',
},
```

### Conditional Registration in `src/main.ts`

```typescript
if (args.compact) {
  registerTool(
    buildCompactTool({
      categoryEmulation: args.categoryEmulation,
      categoryPerformance: args.categoryPerformance,
      categoryNetwork: args.categoryNetwork,
    }),
  );
} else {
  for (const tool of tools) {
    registerTool(tool);
  }
}
```

### Usage Examples

```bash
npx chrome-devtools-mcp --compact                           # unified tool mode
npx chrome-devtools-mcp --compact --no-category-performance # without perf actions
```

## File Structure

### New Files

- `src/tools/compact.ts` - schema, description, help, dispatcher
- `tests/tools/compact.test.ts` - tests for compact mode

### Modified Files

- `src/cli.ts` - add `--compact` option
- `src/main.ts` - conditional tool registration

### Unchanged Files

All existing tool files (`src/tools/input.ts`, etc.) remain untouched - they are the source of truth for handler logic.

## Testing

Test cases for `tests/tools/compact.test.ts`:

1. Schema validation - valid params for each action accepted
2. Schema validation - invalid/extra params rejected
3. Dispatch - each action routes to correct handler
4. Help action - returns documentation
5. Category filtering - disabled categories excluded from schema/description/help
6. Integration - verify responses match individual tool responses
