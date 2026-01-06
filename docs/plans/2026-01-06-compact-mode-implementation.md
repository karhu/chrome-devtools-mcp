# Compact Mode Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add `--compact` CLI flag that exposes all 26 tools as a single `chrome_devtools` tool with action discrimination for reduced token usage.

**Architecture:** A new `src/tools/compact.ts` file defines the discriminated union schema and dispatches to existing handlers. The CLI flag conditionally registers either individual tools (default) or the single compact tool. Category flags filter available actions.

**Tech Stack:** Zod discriminated unions, existing MCP SDK patterns, yargs CLI.

---

## Task 1: Add CLI Option

**Files:**

- Modify: `src/cli.ts:166-181`

**Step 1: Add the compact option to cliOptions**

In `src/cli.ts`, add after line 180 (after `categoryNetwork`):

```typescript
  compact: {
    type: 'boolean',
    default: false,
    describe: 'Expose all tools as a single unified tool for reduced token usage.',
  },
```

**Step 2: Add CLI example**

In the examples array (around line 227), add:

```typescript
      ['$0 --compact', 'Expose all tools as a single unified tool'],
```

**Step 3: Run typecheck to verify**

Run: `npm run typecheck`
Expected: No errors

**Step 4: Commit**

```bash
git add src/cli.ts
git commit -m "feat: add --compact CLI option"
```

---

## Task 2: Create Compact Schema File

**Files:**

- Create: `src/tools/compact.ts`

**Step 1: Create the file with shared param fragments and action schemas**

Create `src/tools/compact.ts`:

```typescript
/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {zod, PredefinedNetworkConditions} from '../third_party/index.js';
import type {ResourceType, ConsoleMessageType} from '../third_party/index.js';

import * as consoleTools from './console.js';
import * as emulationTools from './emulation.js';
import * as inputTools from './input.js';
import * as networkTools from './network.js';
import * as pagesTools from './pages.js';
import * as performanceTools from './performance.js';
import * as screenshotTools from './screenshot.js';
import * as scriptTools from './script.js';
import * as snapshotTools from './snapshot.js';
import {ToolCategory} from './categories.js';
import type {ToolDefinition, Context, Response} from './ToolDefinition.js';

// ============================================================================
// Shared Parameter Fragments
// ============================================================================

const uidParam = {
  uid: zod
    .string()
    .describe(
      'The uid of an element on the page from the page content snapshot',
    ),
};

const timeoutParam = {
  timeout: zod
    .number()
    .int()
    .optional()
    .describe(
      'Maximum wait time in milliseconds. If set to 0, the default timeout will be used.',
    ),
};

const paginationParams = {
  pageSize: zod
    .number()
    .int()
    .positive()
    .optional()
    .describe('Maximum number of items to return. When omitted, returns all.'),
  pageIdx: zod
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      'Page number to return (0-based). When omitted, returns the first page.',
    ),
};

const filePathParam = {
  filePath: zod
    .string()
    .optional()
    .describe(
      'The absolute path, or a path relative to the current working directory, to save the output to instead of attaching it to the response.',
    ),
};

// ============================================================================
// Enum Constants
// ============================================================================

const FILTERABLE_RESOURCE_TYPES: readonly [ResourceType, ...ResourceType[]] = [
  'document',
  'stylesheet',
  'image',
  'media',
  'font',
  'script',
  'texttrack',
  'xhr',
  'fetch',
  'prefetch',
  'eventsource',
  'websocket',
  'manifest',
  'signedexchange',
  'ping',
  'cspviolationreport',
  'preflight',
  'fedcm',
  'other',
];

type ConsoleResponseType = ConsoleMessageType | 'issue';
const FILTERABLE_MESSAGE_TYPES: [
  ConsoleResponseType,
  ...ConsoleResponseType[],
] = [
  'log',
  'debug',
  'info',
  'error',
  'warn',
  'dir',
  'dirxml',
  'table',
  'trace',
  'clear',
  'startGroup',
  'startGroupCollapsed',
  'endGroup',
  'assert',
  'profile',
  'profileEnd',
  'count',
  'timeEnd',
  'verbose',
  'issue',
];

const throttlingOptions: [string, ...string[]] = [
  'No emulation',
  'Offline',
  ...Object.keys(PredefinedNetworkConditions),
];

// ============================================================================
// Action Schemas
// ============================================================================

const actionSchemas = [
  // Help action
  zod.object({action: zod.literal('help')}),

  // Input actions
  zod.object({
    action: zod.literal('click'),
    ...uidParam,
    dblClick: zod
      .boolean()
      .optional()
      .describe('Set to true for double clicks. Default is false.'),
  }),
  zod.object({action: zod.literal('hover'), ...uidParam}),
  zod.object({
    action: zod.literal('fill'),
    ...uidParam,
    value: zod.string().describe('The value to fill in'),
  }),
  zod.object({
    action: zod.literal('drag'),
    from_uid: zod.string().describe('The uid of the element to drag'),
    to_uid: zod.string().describe('The uid of the element to drop into'),
  }),
  zod.object({
    action: zod.literal('fill_form'),
    elements: zod
      .array(
        zod.object({
          uid: zod.string().describe('The uid of the element to fill out'),
          value: zod.string().describe('Value for the element'),
        }),
      )
      .describe('Elements from snapshot to fill out.'),
  }),
  zod.object({
    action: zod.literal('upload_file'),
    ...uidParam,
    filePath: zod.string().describe('The local path of the file to upload'),
  }),
  zod.object({
    action: zod.literal('press_key'),
    key: zod
      .string()
      .describe(
        'A key or a combination (e.g., "Enter", "Control+A", "Control+Shift+R"). Modifiers: Control, Shift, Alt, Meta',
      ),
  }),
  zod.object({
    action: zod.literal('handle_dialog'),
    dialogAction: zod
      .enum(['accept', 'dismiss'])
      .describe('Whether to dismiss or accept the dialog'),
    promptText: zod
      .string()
      .optional()
      .describe('Optional prompt text to enter into the dialog.'),
  }),

  // Navigation actions
  zod.object({
    action: zod.literal('navigate_page'),
    type: zod
      .enum(['url', 'back', 'forward', 'reload'])
      .optional()
      .describe(
        'Navigate the page by URL, back or forward in history, or reload.',
      ),
    url: zod.string().optional().describe('Target URL (only type=url)'),
    ignoreCache: zod
      .boolean()
      .optional()
      .describe('Whether to ignore cache on reload.'),
    ...timeoutParam,
  }),
  zod.object({
    action: zod.literal('new_page'),
    url: zod.string().describe('URL to load in a new page.'),
    ...timeoutParam,
  }),
  zod.object({action: zod.literal('list_pages')}),
  zod.object({
    action: zod.literal('select_page'),
    pageIdx: zod
      .number()
      .describe(
        'The index of the page to select. Call list_pages to get available pages.',
      ),
    bringToFront: zod
      .boolean()
      .optional()
      .describe('Whether to focus the page and bring it to the top.'),
  }),
  zod.object({
    action: zod.literal('close_page'),
    pageIdx: zod
      .number()
      .describe(
        'The index of the page to close. Call list_pages to list pages.',
      ),
  }),
  zod.object({
    action: zod.literal('resize_page'),
    width: zod.number().describe('Page width'),
    height: zod.number().describe('Page height'),
  }),
  zod.object({
    action: zod.literal('wait_for'),
    text: zod.string().describe('Text to appear on the page'),
    ...timeoutParam,
  }),

  // Debugging actions
  zod.object({
    action: zod.literal('take_snapshot'),
    verbose: zod
      .boolean()
      .optional()
      .describe(
        'Whether to include all possible information available in the full a11y tree. Default is false.',
      ),
    ...filePathParam,
  }),
  zod.object({
    action: zod.literal('take_screenshot'),
    format: zod
      .enum(['png', 'jpeg', 'webp'])
      .default('png')
      .describe('Type of format to save the screenshot as. Default is "png"'),
    quality: zod
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe(
        'Compression quality for JPEG and WebP formats (0-100). Ignored for PNG.',
      ),
    uid: zod
      .string()
      .optional()
      .describe(
        'The uid of an element to screenshot. If omitted takes a page screenshot.',
      ),
    fullPage: zod
      .boolean()
      .optional()
      .describe(
        'If set to true takes a screenshot of the full page instead of the currently visible viewport. Incompatible with uid.',
      ),
    ...filePathParam,
  }),
  zod.object({
    action: zod.literal('evaluate_script'),
    function: zod
      .string()
      .describe(
        'A JavaScript function declaration to be executed in the page. Example: `() => document.title`',
      ),
    args: zod
      .array(
        zod.object({
          uid: zod
            .string()
            .describe(
              'The uid of an element on the page from the page content snapshot',
            ),
        }),
      )
      .optional()
      .describe('An optional list of arguments to pass to the function.'),
  }),
  zod.object({
    action: zod.literal('list_console_messages'),
    ...paginationParams,
    types: zod
      .array(zod.enum(FILTERABLE_MESSAGE_TYPES))
      .optional()
      .describe('Filter messages by type.'),
    includePreservedMessages: zod
      .boolean()
      .default(false)
      .optional()
      .describe(
        'Set to true to return preserved messages over the last 3 navigations.',
      ),
  }),
  zod.object({
    action: zod.literal('get_console_message'),
    msgid: zod
      .number()
      .describe('The msgid of a console message from list_console_messages.'),
  }),

  // Network actions
  zod.object({
    action: zod.literal('list_network_requests'),
    ...paginationParams,
    resourceTypes: zod
      .array(zod.enum(FILTERABLE_RESOURCE_TYPES))
      .optional()
      .describe('Filter requests by resource type.'),
    includePreservedRequests: zod
      .boolean()
      .default(false)
      .optional()
      .describe(
        'Set to true to return preserved requests over the last 3 navigations.',
      ),
  }),
  zod.object({
    action: zod.literal('get_network_request'),
    reqid: zod
      .number()
      .optional()
      .describe(
        'The reqid of the network request. If omitted returns the currently selected request in DevTools Network panel.',
      ),
  }),

  // Emulation actions
  zod.object({
    action: zod.literal('emulate'),
    networkConditions: zod
      .enum(throttlingOptions)
      .optional()
      .describe('Throttle network. Set to "No emulation" to disable.'),
    cpuThrottlingRate: zod
      .number()
      .min(1)
      .max(20)
      .optional()
      .describe('CPU slowdown factor. Set to 1 to disable throttling.'),
    geolocation: zod
      .object({
        latitude: zod
          .number()
          .min(-90)
          .max(90)
          .describe('Latitude between -90 and 90.'),
        longitude: zod
          .number()
          .min(-180)
          .max(180)
          .describe('Longitude between -180 and 180.'),
      })
      .nullable()
      .optional()
      .describe('Geolocation to emulate. Set to null to clear.'),
  }),

  // Performance actions
  zod.object({
    action: zod.literal('performance_start_trace'),
    reload: zod
      .boolean()
      .describe(
        'Determines if the page should be automatically reloaded once tracing starts.',
      ),
    autoStop: zod
      .boolean()
      .describe(
        'Determines if the trace recording should be automatically stopped.',
      ),
  }),
  zod.object({action: zod.literal('performance_stop_trace')}),
  zod.object({
    action: zod.literal('performance_analyze_insight'),
    insightSetId: zod
      .string()
      .describe('The id for the specific insight set from the trace results.'),
    insightName: zod
      .string()
      .describe(
        'The name of the Insight (e.g., "DocumentLatency" or "LCPBreakdown").',
      ),
  }),
] as const;

export const CompactSchema = zod.discriminatedUnion('action', actionSchemas);
export type CompactParams = zod.infer<typeof CompactSchema>;

// ============================================================================
// Action to Handler Mapping
// ============================================================================

const actionHandlers: Record<string, ToolDefinition> = {
  // Input
  click: inputTools.click,
  hover: inputTools.hover,
  fill: inputTools.fill,
  drag: inputTools.drag,
  fill_form: inputTools.fillForm,
  upload_file: inputTools.uploadFile,
  press_key: inputTools.pressKey,
  handle_dialog: pagesTools.handleDialog,
  // Navigation
  navigate_page: pagesTools.navigatePage,
  new_page: pagesTools.newPage,
  list_pages: pagesTools.listPages,
  select_page: pagesTools.selectPage,
  close_page: pagesTools.closePage,
  resize_page: pagesTools.resizePage,
  wait_for: snapshotTools.waitFor,
  // Debugging
  take_snapshot: snapshotTools.takeSnapshot,
  take_screenshot: screenshotTools.screenshot,
  evaluate_script: scriptTools.evaluateScript,
  list_console_messages: consoleTools.listConsoleMessages,
  get_console_message: consoleTools.getConsoleMessage,
  // Network
  list_network_requests: networkTools.listNetworkRequests,
  get_network_request: networkTools.getNetworkRequest,
  // Emulation
  emulate: emulationTools.emulate,
  // Performance
  performance_start_trace: performanceTools.startTrace,
  performance_stop_trace: performanceTools.stopTrace,
  performance_analyze_insight: performanceTools.analyzeInsight,
};

// ============================================================================
// Action Category Mapping (for filtering)
// ============================================================================

const actionCategories: Record<string, ToolCategory> = {
  click: ToolCategory.INPUT,
  hover: ToolCategory.INPUT,
  fill: ToolCategory.INPUT,
  drag: ToolCategory.INPUT,
  fill_form: ToolCategory.INPUT,
  upload_file: ToolCategory.INPUT,
  press_key: ToolCategory.INPUT,
  handle_dialog: ToolCategory.INPUT,
  navigate_page: ToolCategory.NAVIGATION,
  new_page: ToolCategory.NAVIGATION,
  list_pages: ToolCategory.NAVIGATION,
  select_page: ToolCategory.NAVIGATION,
  close_page: ToolCategory.NAVIGATION,
  resize_page: ToolCategory.EMULATION,
  wait_for: ToolCategory.NAVIGATION,
  take_snapshot: ToolCategory.DEBUGGING,
  take_screenshot: ToolCategory.DEBUGGING,
  evaluate_script: ToolCategory.DEBUGGING,
  list_console_messages: ToolCategory.DEBUGGING,
  get_console_message: ToolCategory.DEBUGGING,
  list_network_requests: ToolCategory.NETWORK,
  get_network_request: ToolCategory.NETWORK,
  emulate: ToolCategory.EMULATION,
  performance_start_trace: ToolCategory.PERFORMANCE,
  performance_stop_trace: ToolCategory.PERFORMANCE,
  performance_analyze_insight: ToolCategory.PERFORMANCE,
};

// ============================================================================
// Help Text
// ============================================================================

function buildHelpText(enabledActions: string[]): string {
  const sections: Record<string, string[]> = {
    Input: [],
    Navigation: [],
    Debugging: [],
    Network: [],
    Emulation: [],
    Performance: [],
  };

  const categoryNames: Record<ToolCategory, string> = {
    [ToolCategory.INPUT]: 'Input',
    [ToolCategory.NAVIGATION]: 'Navigation',
    [ToolCategory.DEBUGGING]: 'Debugging',
    [ToolCategory.NETWORK]: 'Network',
    [ToolCategory.EMULATION]: 'Emulation',
    [ToolCategory.PERFORMANCE]: 'Performance',
  };

  const actionDocs: Record<string, string> = {
    click:
      '{"action": "click", "uid": "..."} - Click element. Add "dblClick": true for double click.',
    hover: '{"action": "hover", "uid": "..."} - Hover over element.',
    fill: '{"action": "fill", "uid": "...", "value": "..."} - Type into input/textarea or select option.',
    drag: '{"action": "drag", "from_uid": "...", "to_uid": "..."} - Drag element onto another.',
    fill_form:
      '{"action": "fill_form", "elements": [{"uid": "...", "value": "..."}]} - Fill multiple form fields.',
    upload_file:
      '{"action": "upload_file", "uid": "...", "filePath": "..."} - Upload file through input.',
    press_key:
      '{"action": "press_key", "key": "Enter"} - Press key. Modifiers: Control+A, Shift+Tab, etc.',
    handle_dialog:
      '{"action": "handle_dialog", "dialogAction": "accept"|"dismiss"} - Handle browser dialog.',
    navigate_page:
      '{"action": "navigate_page", "url": "..."} - Navigate to URL. Or type: "back"|"forward"|"reload".',
    new_page: '{"action": "new_page", "url": "..."} - Open URL in new page.',
    list_pages: '{"action": "list_pages"} - List all open pages.',
    select_page:
      '{"action": "select_page", "pageIdx": 0} - Select page by index.',
    close_page: '{"action": "close_page", "pageIdx": 0} - Close page by index.',
    resize_page:
      '{"action": "resize_page", "width": 1280, "height": 720} - Resize page viewport.',
    wait_for:
      '{"action": "wait_for", "text": "..."} - Wait for text to appear on page.',
    take_snapshot:
      '{"action": "take_snapshot"} - Get page content with element uids. Add "verbose": true for full a11y tree.',
    take_screenshot:
      '{"action": "take_screenshot"} - Screenshot viewport. Add "fullPage": true or "uid": "..." for element.',
    evaluate_script:
      '{"action": "evaluate_script", "function": "() => document.title"} - Run JS in page.',
    list_console_messages:
      '{"action": "list_console_messages"} - List console messages. Filter with "types": ["error"].',
    get_console_message:
      '{"action": "get_console_message", "msgid": 0} - Get console message details.',
    list_network_requests:
      '{"action": "list_network_requests"} - List network requests. Filter with "resourceTypes": ["fetch"].',
    get_network_request:
      '{"action": "get_network_request", "reqid": 0} - Get network request details.',
    emulate:
      '{"action": "emulate", "networkConditions": "Slow 3G"} - Emulate network/CPU/geolocation.',
    performance_start_trace:
      '{"action": "performance_start_trace", "reload": true, "autoStop": true} - Start performance trace.',
    performance_stop_trace:
      '{"action": "performance_stop_trace"} - Stop performance trace.',
    performance_analyze_insight:
      '{"action": "performance_analyze_insight", "insightSetId": "...", "insightName": "..."} - Analyze trace insight.',
  };

  for (const action of enabledActions) {
    const category = actionCategories[action];
    if (category !== undefined) {
      const sectionName = categoryNames[category];
      const doc = actionDocs[action];
      if (doc && sections[sectionName]) {
        sections[sectionName].push(doc);
      }
    }
  }

  const lines = ['# Chrome DevTools MCP - Full Documentation\n'];
  for (const [sectionName, docs] of Object.entries(sections)) {
    if (docs.length > 0) {
      lines.push(`## ${sectionName}\n`);
      for (const doc of docs) {
        lines.push(doc);
      }
      lines.push('');
    }
  }

  lines.push('## Tips\n');
  lines.push('- Always take_snapshot first to get element uids');
  lines.push('- uids look like "s1_3" where s1 is snapshot id');
  lines.push('- Pagination: add "pageSize" and "pageIdx" to list actions');
  lines.push('- Timeouts: add "timeout" (ms) to navigation actions');

  return lines.join('\n');
}

// ============================================================================
// Description Builder
// ============================================================================

function buildDescription(enabledActions: string[]): string {
  const actionList = enabledActions.join(', ');
  return `Chrome DevTools browser automation. Use {"action": "help"} for full documentation.

Actions: ${actionList}

Common examples:
{"action": "take_snapshot"} - get page content with element uids
{"action": "click", "uid": "s1_3"} - click element
{"action": "fill", "uid": "s1_5", "value": "hello"} - type into input
{"action": "navigate_page", "url": "https://example.com"} - go to URL
{"action": "help"} - full documentation`;
}

// ============================================================================
// Compact Tool Builder
// ============================================================================

export interface CompactToolOptions {
  categoryEmulation: boolean;
  categoryPerformance: boolean;
  categoryNetwork: boolean;
}

export function buildCompactTool(options: CompactToolOptions): ToolDefinition {
  // Filter actions based on category flags
  const enabledActions = Object.keys(actionHandlers).filter(action => {
    const category = actionCategories[action];
    if (category === ToolCategory.EMULATION && !options.categoryEmulation)
      return false;
    if (category === ToolCategory.PERFORMANCE && !options.categoryPerformance)
      return false;
    if (category === ToolCategory.NETWORK && !options.categoryNetwork)
      return false;
    return true;
  });

  // Always include help
  const allActions = ['help', ...enabledActions];

  const description = buildDescription(allActions);
  const helpText = buildHelpText(enabledActions);

  return {
    name: 'chrome_devtools',
    description,
    annotations: {
      category: ToolCategory.DEBUGGING,
      readOnlyHint: false,
    },
    schema: {
      params: CompactSchema,
    },
    handler: async (
      request: {params: {params: CompactParams}},
      response: Response,
      context: Context,
    ) => {
      const params = request.params.params;

      if (params.action === 'help') {
        response.appendResponseLine(helpText);
        return;
      }

      const tool = actionHandlers[params.action];
      if (!tool) {
        throw new Error(`Unknown action: ${params.action}`);
      }

      // Check if action is enabled
      if (!enabledActions.includes(params.action)) {
        throw new Error(
          `Action "${params.action}" is disabled by category flags.`,
        );
      }

      // Transform params for handle_dialog (rename dialogAction -> action)
      let handlerParams = params as Record<string, unknown>;
      if (params.action === 'handle_dialog' && 'dialogAction' in params) {
        handlerParams = {...params, action: params.dialogAction};
      }

      await tool.handler({params: handlerParams}, response, context);
    },
  };
}
```

**Step 2: Run typecheck to verify**

Run: `npm run typecheck`
Expected: No errors (or fix any type issues)

**Step 3: Commit**

```bash
git add src/tools/compact.ts
git commit -m "feat: add compact tool schema, dispatcher, and help text"
```

---

## Task 3: Integrate Compact Tool in Main

**Files:**

- Modify: `src/main.ts:27,105-174`

**Step 1: Add import for compact tool builder**

At line 27 (after `import {tools}`), add:

```typescript
import {buildCompactTool} from './tools/compact.js';
```

**Step 2: Modify tool registration logic**

Replace the existing tool registration loop (lines 172-174) with conditional logic:

```typescript
if (args.compact) {
  // Register single unified tool
  const compactTool = buildCompactTool({
    categoryEmulation: args.categoryEmulation !== false,
    categoryPerformance: args.categoryPerformance !== false,
    categoryNetwork: args.categoryNetwork !== false,
  });
  registerTool(compactTool);
} else {
  // Register individual tools (existing behavior)
  for (const tool of tools) {
    registerTool(tool);
  }
}
```

**Step 3: Run typecheck to verify**

Run: `npm run typecheck`
Expected: No errors

**Step 4: Commit**

```bash
git add src/main.ts
git commit -m "feat: conditionally register compact tool based on --compact flag"
```

---

## Task 4: Add Basic Unit Tests

**Files:**

- Create: `tests/tools/compact.test.ts`

**Step 1: Create test file with schema validation tests**

Create `tests/tools/compact.test.ts`:

```typescript
/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {describe, test} from 'node:test';
import assert from 'node:assert';
import {CompactSchema, buildCompactTool} from '../../src/tools/compact.js';

describe('CompactSchema', () => {
  describe('help action', () => {
    test('accepts help action with no params', () => {
      const result = CompactSchema.safeParse({action: 'help'});
      assert.strictEqual(result.success, true);
    });

    test('rejects help action with extra params', () => {
      const result = CompactSchema.safeParse({action: 'help', foo: 'bar'});
      assert.strictEqual(result.success, false);
    });
  });

  describe('click action', () => {
    test('accepts click with uid', () => {
      const result = CompactSchema.safeParse({action: 'click', uid: 's1_3'});
      assert.strictEqual(result.success, true);
    });

    test('accepts click with uid and dblClick', () => {
      const result = CompactSchema.safeParse({
        action: 'click',
        uid: 's1_3',
        dblClick: true,
      });
      assert.strictEqual(result.success, true);
    });

    test('rejects click without uid', () => {
      const result = CompactSchema.safeParse({action: 'click'});
      assert.strictEqual(result.success, false);
    });
  });

  describe('fill action', () => {
    test('accepts fill with uid and value', () => {
      const result = CompactSchema.safeParse({
        action: 'fill',
        uid: 's1_5',
        value: 'hello',
      });
      assert.strictEqual(result.success, true);
    });

    test('rejects fill without value', () => {
      const result = CompactSchema.safeParse({action: 'fill', uid: 's1_5'});
      assert.strictEqual(result.success, false);
    });
  });

  describe('navigate_page action', () => {
    test('accepts navigate_page with url', () => {
      const result = CompactSchema.safeParse({
        action: 'navigate_page',
        url: 'https://example.com',
      });
      assert.strictEqual(result.success, true);
    });

    test('accepts navigate_page with type', () => {
      const result = CompactSchema.safeParse({
        action: 'navigate_page',
        type: 'back',
      });
      assert.strictEqual(result.success, true);
    });

    test('accepts navigate_page with timeout', () => {
      const result = CompactSchema.safeParse({
        action: 'navigate_page',
        url: 'https://example.com',
        timeout: 5000,
      });
      assert.strictEqual(result.success, true);
    });
  });

  describe('take_snapshot action', () => {
    test('accepts take_snapshot with no params', () => {
      const result = CompactSchema.safeParse({action: 'take_snapshot'});
      assert.strictEqual(result.success, true);
    });

    test('accepts take_snapshot with verbose', () => {
      const result = CompactSchema.safeParse({
        action: 'take_snapshot',
        verbose: true,
      });
      assert.strictEqual(result.success, true);
    });
  });

  describe('list_console_messages action', () => {
    test('accepts with pagination params', () => {
      const result = CompactSchema.safeParse({
        action: 'list_console_messages',
        pageSize: 10,
        pageIdx: 0,
      });
      assert.strictEqual(result.success, true);
    });

    test('accepts with types filter', () => {
      const result = CompactSchema.safeParse({
        action: 'list_console_messages',
        types: ['error', 'warn'],
      });
      assert.strictEqual(result.success, true);
    });
  });

  describe('emulate action', () => {
    test('accepts with networkConditions', () => {
      const result = CompactSchema.safeParse({
        action: 'emulate',
        networkConditions: 'Slow 3G',
      });
      assert.strictEqual(result.success, true);
    });

    test('accepts with geolocation', () => {
      const result = CompactSchema.safeParse({
        action: 'emulate',
        geolocation: {latitude: 37.7749, longitude: -122.4194},
      });
      assert.strictEqual(result.success, true);
    });

    test('accepts with null geolocation to clear', () => {
      const result = CompactSchema.safeParse({
        action: 'emulate',
        geolocation: null,
      });
      assert.strictEqual(result.success, true);
    });
  });

  describe('performance_start_trace action', () => {
    test('accepts with reload and autoStop', () => {
      const result = CompactSchema.safeParse({
        action: 'performance_start_trace',
        reload: true,
        autoStop: true,
      });
      assert.strictEqual(result.success, true);
    });

    test('rejects without required params', () => {
      const result = CompactSchema.safeParse({
        action: 'performance_start_trace',
      });
      assert.strictEqual(result.success, false);
    });
  });

  describe('unknown action', () => {
    test('rejects unknown action', () => {
      const result = CompactSchema.safeParse({action: 'unknown_action'});
      assert.strictEqual(result.success, false);
    });
  });
});

describe('buildCompactTool', () => {
  test('returns tool with chrome_devtools name', () => {
    const tool = buildCompactTool({
      categoryEmulation: true,
      categoryPerformance: true,
      categoryNetwork: true,
    });
    assert.strictEqual(tool.name, 'chrome_devtools');
  });

  test('description includes help action', () => {
    const tool = buildCompactTool({
      categoryEmulation: true,
      categoryPerformance: true,
      categoryNetwork: true,
    });
    assert.ok(tool.description.includes('{"action": "help"}'));
  });

  test('description excludes performance actions when disabled', () => {
    const tool = buildCompactTool({
      categoryEmulation: true,
      categoryPerformance: false,
      categoryNetwork: true,
    });
    assert.ok(!tool.description.includes('performance_start_trace'));
    assert.ok(!tool.description.includes('performance_stop_trace'));
  });

  test('description excludes network actions when disabled', () => {
    const tool = buildCompactTool({
      categoryEmulation: true,
      categoryPerformance: true,
      categoryNetwork: false,
    });
    assert.ok(!tool.description.includes('list_network_requests'));
    assert.ok(!tool.description.includes('get_network_request'));
  });

  test('description excludes emulation actions when disabled', () => {
    const tool = buildCompactTool({
      categoryEmulation: false,
      categoryPerformance: true,
      categoryNetwork: true,
    });
    assert.ok(!tool.description.includes('emulate'));
    assert.ok(!tool.description.includes('resize_page'));
  });
});
```

**Step 2: Run tests to verify they pass**

Run: `npm run test:no-build`
Expected: All tests pass

**Step 3: Commit**

```bash
git add tests/tools/compact.test.ts
git commit -m "test: add unit tests for compact schema and builder"
```

---

## Task 5: Add Integration Tests

**Files:**

- Modify: `tests/tools/compact.test.ts`

**Step 1: Add integration tests that use the server**

Append to `tests/tools/compact.test.ts`:

```typescript
import {startServer} from '../server.js';

describe('compact tool integration', () => {
  test('help action returns documentation', async () => {
    const server = await startServer(['--compact']);
    try {
      const result = await server.callTool('chrome_devtools', {
        params: {action: 'help'},
      });
      assert.ok(result.content.length > 0);
      const text =
        result.content[0].type === 'text' ? result.content[0].text : '';
      assert.ok(text.includes('Chrome DevTools MCP'));
      assert.ok(text.includes('## Input'));
      assert.ok(text.includes('click'));
    } finally {
      await server.close();
    }
  });

  test('take_snapshot action works', async () => {
    const server = await startServer(['--compact']);
    try {
      // First navigate to a page
      await server.callTool('chrome_devtools', {
        params: {action: 'navigate_page', url: 'data:text/html,<h1>Test</h1>'},
      });

      // Then take snapshot
      const result = await server.callTool('chrome_devtools', {
        params: {action: 'take_snapshot'},
      });

      assert.ok(result.content.length > 0);
      const text = result.content.find(c => c.type === 'text')?.text ?? '';
      assert.ok(text.includes('Test') || text.includes('heading'));
    } finally {
      await server.close();
    }
  });

  test('disabled category actions throw error', async () => {
    const server = await startServer([
      '--compact',
      '--no-category-performance',
    ]);
    try {
      const result = await server.callTool('chrome_devtools', {
        params: {
          action: 'performance_start_trace',
          reload: true,
          autoStop: true,
        },
      });
      assert.ok(result.isError);
      const text =
        result.content[0].type === 'text' ? result.content[0].text : '';
      assert.ok(text.includes('disabled'));
    } finally {
      await server.close();
    }
  });
});
```

**Step 2: Run tests to verify they pass**

Run: `npm test`
Expected: All tests pass

**Step 3: Commit**

```bash
git add tests/tools/compact.test.ts
git commit -m "test: add integration tests for compact tool"
```

---

## Task 6: Update Documentation

**Files:**

- Modify: `docs/tool-reference.md` (regenerate)

**Step 1: Regenerate tool documentation**

Run: `npm run docs`

**Step 2: Verify the documentation includes compact mode info**

The generated docs should reflect the existing tools. No special compact mode docs needed in the auto-generated reference.

**Step 3: Commit if changes were made**

```bash
git add docs/
git commit -m "docs: regenerate tool reference"
```

---

## Task 7: Final Verification

**Step 1: Run full test suite**

Run: `npm test`
Expected: All 218+ tests pass

**Step 2: Run linting and formatting**

Run: `npm run check-format`
Expected: No errors

**Step 3: Test manually with MCP inspector**

Run: `npx @modelcontextprotocol/inspector node build/src/index.js -- --compact`

Verify:

- Single `chrome_devtools` tool appears
- `{"action": "help"}` returns full documentation
- `{"action": "take_snapshot"}` works
- `{"action": "click", "uid": "..."}` works after snapshot

**Step 4: Final commit if any fixes needed**

```bash
git add -A
git commit -m "chore: final cleanup for compact mode"
```

---

## Summary

| Task | Description           | Files                         |
| ---- | --------------------- | ----------------------------- |
| 1    | Add CLI option        | `src/cli.ts`                  |
| 2    | Create compact schema | `src/tools/compact.ts`        |
| 3    | Integrate in main     | `src/main.ts`                 |
| 4    | Add unit tests        | `tests/tools/compact.test.ts` |
| 5    | Add integration tests | `tests/tools/compact.test.ts` |
| 6    | Update docs           | `docs/tool-reference.md`      |
| 7    | Final verification    | -                             |
