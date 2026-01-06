/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {zod, PredefinedNetworkConditions} from '../third_party/index.js';
import type {ResourceType, ConsoleMessageType} from '../third_party/index.js';

import {ToolCategory} from './categories.js';
import * as consoleTools from './console.js';
import * as emulationTools from './emulation.js';
import * as inputTools from './input.js';
import * as networkTools from './network.js';
import * as pagesTools from './pages.js';
import * as performanceTools from './performance.js';
import * as screenshotTools from './screenshot.js';
import * as scriptTools from './script.js';
import * as snapshotTools from './snapshot.js';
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const actionHandlers: Record<string, ToolDefinition<any>> = {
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

export function buildCompactTool(
  options: CompactToolOptions,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): ToolDefinition<any> {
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

  const handler = async (
    request: {params: {params: CompactParams}},
    response: Response,
    context: Context,
  ): Promise<void> => {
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
  };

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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    handler: handler as any,
  };
}
