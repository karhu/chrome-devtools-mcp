/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert';
import {describe, test} from 'node:test';

import {CompactSchema, buildCompactTool} from '../../src/tools/compact.js';

describe('CompactSchema', () => {
  describe('help action', () => {
    test('accepts help action with no params', () => {
      const result = CompactSchema.safeParse({action: 'help'});
      assert.strictEqual(result.success, true);
    });

    test('allows help action with extra params (zod default behavior)', () => {
      // Zod by default strips extra params rather than rejecting them
      const result = CompactSchema.safeParse({action: 'help', foo: 'bar'});
      assert.strictEqual(result.success, true);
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
