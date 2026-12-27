import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ICON_CATALOG,
  ICON_CATEGORIES,
  filterIconCatalog,
  getLucideIconById,
} from '@/lib/categories/iconCatalog';
import {
  extractLastGrapheme,
  isEmojiIcon,
  isMaterialSymbolName,
} from '@/components/ui/CategoryIcon';

test('icon catalog contains all 14 groups and supports local keyword search', () => {
  assert.equal(ICON_CATEGORIES.length, 14);
  assert.ok(ICON_CATALOG.length >= 80);

  assert.ok(filterIconCatalog('food', 'All').some((i) => i.id === 'utensils'));
  assert.ok(filterIconCatalog('coffee', 'All').some((i) => i.id === 'coffee'));
  assert.ok(filterIconCatalog('transport', 'All').some((i) => i.id === 'car'));
  assert.ok(filterIconCatalog('bank', 'All').some((i) => i.id === 'landmark'));
  assert.ok(filterIconCatalog('health', 'All').some((i) => i.id === 'hospital'));
  assert.ok(filterIconCatalog('home', 'All').some((i) => i.id === 'house'));
  assert.ok(filterIconCatalog('shopping', 'All').some((i) => i.id === 'shopping-cart'));

  assert.equal(filterIconCatalog('', 'Education').some((i) => i.id === 'graduation-cap'), true);
  assert.equal(filterIconCatalog('', 'Education').some((i) => i.id === 'utensils'), false);
  assert.equal(filterIconCatalog('xyznonexistent', 'All').length, 0);
});

test('category icon helpers distinguish Lucide IDs, legacy Material Symbols, and emojis', () => {
  assert.ok(getLucideIconById('utensils'));
  assert.ok(getLucideIconById('graduation-cap'));
  assert.equal(getLucideIconById('non-existent'), undefined);

  assert.equal(isEmojiIcon('utensils'), false);
  assert.equal(isEmojiIcon('graduation-cap'), false);
  assert.equal(isEmojiIcon('restaurant'), false);
  assert.equal(isEmojiIcon('🍜'), true);
  assert.equal(isEmojiIcon('🛍️'), true);

  assert.equal(isMaterialSymbolName('restaurant'), true);
  assert.equal(isMaterialSymbolName('graduation-cap'), false);
  assert.equal(extractLastGrapheme('☕🍜'), '🍜');
  assert.equal(extractLastGrapheme('✈️'), '✈️');
});
