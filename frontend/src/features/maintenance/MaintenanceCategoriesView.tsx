'use client';

import { useCallback, useEffect, useState } from 'react';
import { IconPicker } from '@/components/categories/IconPicker';
import { useAppContext } from '@/components/layout/AppContext';
import { CategoryIcon } from '@/components/ui/CategoryIcon';
import { FormattedNumberInput } from '@/components/ui/FormattedNumberInput';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  Modal,
  StatusBadge,
} from '@/components/ui/StateViews';
import { apiFetch } from '@/lib/api/client';
import { formatQuantityDisplay, parseIndonesianNumber } from '@/lib/formatters/indonesianNumber';
import type {
  MaintenanceCategoryRecord,
  SparepartItemType,
  SparepartRecord,
} from '@/types/maintenance';

const COMMON_UNITS = ['Pcs', 'Liter', 'Kg', 'Set', 'Bottle', 'Box', 'Meter', 'Unit'];

export function MaintenanceCategoriesView() {
  const { activeWorkspaceId, dataVersion, bumpDataVersion, notify } = useAppContext();
  const [tab, setTab] = useState<'spareparts' | 'categories'>('spareparts');

  const [categories, setCategories] = useState<MaintenanceCategoryRecord[]>([]);
  const [spareparts, setSpareparts] = useState<SparepartRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<MaintenanceCategoryRecord | null>(null);
  const [catName, setCatName] = useState('');
  const [catIcon, setCatIcon] = useState('package');
  const [catColor, setCatColor] = useState('#1B1E17');
  const [catDesc, setCatDesc] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  // Sparepart modal
  const [spModalOpen, setSpModalOpen] = useState(false);
  const [editingSp, setEditingSp] = useState<SparepartRecord | null>(null);
  const [spName, setSpName] = useState('');
  const [spIcon, setSpIcon] = useState('package');
  const [spCatId, setSpCatId] = useState('');
  const [spType, setSpType] = useState<SparepartItemType>('solid');
  const [spUnit, setSpUnit] = useState('Pcs');
  const [spMinStock, setSpMinStock] = useState('5');
  const [spInitStock, setSpInitStock] = useState('0');
  const [spDesc, setSpDesc] = useState('');
  const [savingSp, setSavingSp] = useState(false);

  // Delete confirm
  const [deleteCatTarget, setDeleteCatTarget] = useState<MaintenanceCategoryRecord | null>(null);
  const [deleteSpTarget, setDeleteSpTarget] = useState<SparepartRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [cRes, sRes] = await Promise.all([
      apiFetch<MaintenanceCategoryRecord[]>('/api/v1/maintenance/categories'),
      apiFetch<{ items: SparepartRecord[] }>('/api/v1/maintenance/spareparts?limit=200'),
    ]);
    if (!cRes.success || !sRes.success) {
      setError(cRes.message || sRes.message || 'Could not load master data.');
      setLoading(false);
      return;
    }
    setCategories(Array.isArray(cRes.data) ? cRes.data : []);
    setSpareparts(Array.isArray(sRes.data?.items) ? sRes.data.items : []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, activeWorkspaceId, dataVersion]);

  const openAddCat = () => {
    setEditingCat(null);
    setCatName('');
    setCatIcon('package');
    setCatColor('#1B1E17');
    setCatDesc('');
    setCatModalOpen(true);
  };

  const openEditCat = (cat: MaintenanceCategoryRecord) => {
    setEditingCat(cat);
    setCatName(cat.name);
    setCatIcon(cat.icon);
    setCatColor(cat.color);
    setCatDesc(cat.description ?? '');
    setCatModalOpen(true);
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (catName.trim().length < 2) {
      notify('Category name must be at least 2 characters.', 'error');
      return;
    }
    setSavingCat(true);
    const res = editingCat
      ? await apiFetch<MaintenanceCategoryRecord>(`/api/v1/maintenance/categories/${editingCat.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: catName.trim(),
            icon: catIcon,
            color: catColor,
            description: catDesc.trim() || null,
          }),
        })
      : await apiFetch<MaintenanceCategoryRecord>('/api/v1/maintenance/categories', {
          method: 'POST',
          body: JSON.stringify({
            name: catName.trim(),
            icon: catIcon,
            color: catColor,
            description: catDesc.trim() || null,
          }),
        });
    setSavingCat(false);
    if (!res.success) {
      notify(res.message || 'Failed to save category.', 'error');
      return;
    }
    const savedCat = res.data;
    if (savedCat && savedCat.id) {
      setCategories((prev) => {
        const idx = prev.findIndex((c) => c.id === savedCat.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = savedCat;
          return next;
        }
        return [...prev, savedCat].sort((a, b) => a.name.localeCompare(b.name));
      });
      if (!editingCat) {
        setSpCatId(String(savedCat.id));
      }
    }
    notify(editingCat ? 'Category updated.' : 'Category created.', 'success');
    setCatModalOpen(false);
    bumpDataVersion();
    void loadData();
  };

  const openAddSp = () => {
    setEditingSp(null);
    setSpName('');
    setSpIcon('package');
    setSpCatId(categories[0] ? String(categories[0].id) : '');
    setSpType('solid');
    setSpUnit('Pcs');
    setSpMinStock('5');
    setSpInitStock('0');
    setSpDesc('');
    setSpModalOpen(true);
  };

  const openEditSp = (sp: SparepartRecord) => {
    setEditingSp(sp);
    setSpName(sp.name);
    setSpIcon(sp.icon || sp.categoryIcon || 'package');
    setSpCatId(String(sp.categoryId));
    setSpType(sp.itemType);
    setSpUnit(sp.unit);
    setSpMinStock(String(sp.minStock));
    setSpInitStock(String(sp.currentStock));
    setSpDesc(sp.description ?? '');
    setSpModalOpen(true);
  };

  const saveSparepart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spName.trim() || !spCatId || !spUnit.trim()) {
      notify('Name, category, and unit are required.', 'error');
      return;
    }
    const minStockNum = parseIndonesianNumber(spMinStock) ?? 0;
    const initStockNum = parseIndonesianNumber(spInitStock) ?? 0;

    setSavingSp(true);
    const res = editingSp
      ? await apiFetch<SparepartRecord>(`/api/v1/maintenance/spareparts/${editingSp.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: spName.trim(),
            icon: spIcon || null,
            categoryId: Number(spCatId),
            itemType: spType,
            unit: spUnit.trim(),
            minStock: minStockNum,
            description: spDesc.trim() || null,
          }),
        })
      : await apiFetch<SparepartRecord>('/api/v1/maintenance/spareparts', {
          method: 'POST',
          body: JSON.stringify({
            name: spName.trim(),
            icon: spIcon || null,
            categoryId: Number(spCatId),
            itemType: spType,
            unit: spUnit.trim(),
            minStock: minStockNum,
            initialStock: initStockNum,
            description: spDesc.trim() || null,
          }),
        });
    setSavingSp(false);
    if (!res.success) {
      notify(res.message || 'Failed to save sparepart.', 'error');
      return;
    }
    const savedSp = res.data;
    if (savedSp && savedSp.id) {
      setSpareparts((prev) => {
        const idx = prev.findIndex((s) => s.id === savedSp.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = savedSp;
          return next;
        }
        return [savedSp, ...prev];
      });
    }
    notify(editingSp ? 'Sparepart updated.' : 'Sparepart added.', 'success');
    setSpModalOpen(false);
    bumpDataVersion();
    void loadData();
  };

  const handleConfirmDeleteCat = async () => {
    if (!deleteCatTarget) return;
    setDeleting(true);
    const res = await apiFetch(`/api/v1/maintenance/categories/${deleteCatTarget.id}`, {
      method: 'DELETE',
    });
    setDeleting(false);
    if (!res.success) {
      notify(res.message || 'Cannot delete category.', 'error');
      setDeleteCatTarget(null);
      return;
    }
    const deletedId = deleteCatTarget.id;
    setCategories((prev) => prev.filter((c) => c.id !== deletedId));
    notify('Category deleted.', 'success');
    setDeleteCatTarget(null);
    bumpDataVersion();
    void loadData();
  };

  const handleConfirmDeleteSp = async () => {
    if (!deleteSpTarget) return;
    setDeleting(true);
    const res = await apiFetch(`/api/v1/maintenance/spareparts/${deleteSpTarget.id}`, {
      method: 'DELETE',
    });
    setDeleting(false);
    if (!res.success) {
      notify(res.message || 'Failed to delete sparepart.', 'error');
      setDeleteSpTarget(null);
      return;
    }
    const deletedId = deleteSpTarget.id;
    setSpareparts((prev) => prev.filter((s) => s.id !== deletedId));
    notify('Sparepart deleted.', 'success');
    setDeleteSpTarget(null);
    bumpDataVersion();
    void loadData();
  };

  const q = search.trim().toLowerCase();
  const filteredCats = categories.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      (c.description ?? '').toLowerCase().includes(q)
  );
  const filteredSps = spareparts.filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.categoryName.toLowerCase().includes(q) ||
      s.unit.toLowerCase().includes(q)
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[22px] font-bold tracking-tight text-on-surface">
            Stock & Categories
          </h2>
          <p className="text-[13px] text-on-surface-variant">
            Manage sparepart master data, categories, icons, units, and minimum stock rules.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={openAddCat}
            className="h-10 px-4 rounded-[10px] border border-outline-strong bg-surface text-on-surface text-[13px] font-semibold hover:bg-surface-container-high"
          >
            + Add Category
          </button>
          <button
            type="button"
            onClick={openAddSp}
            className="h-10 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold hover:brightness-95"
          >
            + Add Sparepart
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-full bg-surface-container-high border border-outline w-fit">
          <button
            type="button"
            onClick={() => setTab('spareparts')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'spareparts'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Spareparts ({spareparts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('categories')}
            className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${
              tab === 'categories'
                ? 'bg-secondary text-on-secondary'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Categories ({categories.length})
          </button>
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tab === 'spareparts' ? 'Search spareparts...' : 'Search categories...'}
          aria-label="Search master data"
          className="h-10 w-full sm:w-64 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
        />
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} height="h-14" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : tab === 'categories' ? (
        filteredCats.length === 0 ? (
          <EmptyState
            icon="category"
            title="No categories found"
            description="Create categories to organize your spareparts."
            actionLabel="Add Category"
            onAction={openAddCat}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {filteredCats.map((cat) => (
              <div
                key={cat.id}
                className="dtl-card-hover bg-surface border border-outline rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <span className="w-10 h-10 rounded-[10px] bg-surface-container border border-outline flex items-center justify-center shrink-0">
                    <CategoryIcon icon={cat.icon} sizeClass="text-[20px]" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[14px] font-semibold text-on-surface truncate">{cat.name}</h3>
                    <p className="text-[12px] text-on-surface-variant line-clamp-2 mt-0.5">
                      {cat.description || 'No description'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-outline">
                  <StatusBadge tone="neutral">{cat.sparepartCount} items</StatusBadge>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditCat(cat)}
                      className="px-2.5 py-1 rounded-[8px] border border-outline text-[12px] font-medium text-on-surface hover:bg-surface-container"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteCatTarget(cat)}
                      className="px-2.5 py-1 rounded-[8px] border border-outline text-[12px] font-medium text-expense hover:bg-expense-bg"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredSps.length === 0 ? (
        <EmptyState
          icon="inventory_2"
          title="No spareparts found"
          description="Add spareparts with units and minimum stock thresholds."
          actionLabel="Add Sparepart"
          onAction={openAddSp}
        />
      ) : (
        <div className="bg-surface border border-outline rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="bg-surface-container-high border-b border-outline text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3 px-4">Sparepart</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Unit</th>
                  <th className="py-3 px-4 text-right">Stock</th>
                  <th className="py-3 px-4 text-right">Min Stock</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline text-[13px]">
                {filteredSps.map((sp) => (
                  <tr key={sp.id} className="dtl-row-hover">
                    <td className="py-3 px-4 font-semibold text-on-surface">
                      <span className="inline-flex items-center gap-2">
                        <CategoryIcon icon={sp.icon || sp.categoryIcon} sizeClass="text-[17px]" />
                        <span>{sp.name}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-on-surface-variant">{sp.categoryName}</td>
                    <td className="py-3 px-4 capitalize text-on-surface-variant">{sp.itemType}</td>
                    <td className="py-3 px-4 text-on-surface">{sp.unit}</td>
                    <td className="py-3 px-4 text-right font-semibold text-on-surface tabular-nums">
                      {formatQuantityDisplay(sp.currentStock)}
                    </td>
                    <td className="py-3 px-4 text-right text-on-surface-variant tabular-nums">
                      {formatQuantityDisplay(sp.minStock)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditSp(sp)}
                          className="px-2.5 py-1 rounded-[8px] border border-outline text-[12px] font-medium text-on-surface hover:bg-surface-container"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteSpTarget(sp)}
                          className="px-2.5 py-1 rounded-[8px] border border-outline text-[12px] font-medium text-expense hover:bg-expense-bg"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Category Modal */}
      <Modal
        open={catModalOpen}
        title={editingCat ? 'Edit Category' : 'Add Category'}
        onClose={() => setCatModalOpen(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={(e) => void saveCategory(e)} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="mc-cat-name" className="text-[12px] font-semibold text-on-surface">
              Category Name
            </label>
            <input
              id="mc-cat-name"
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="e.g. Lubricant"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-on-surface">Category Icon</span>
            <IconPicker
              value={catIcon}
              onChange={(next) => setCatIcon(next)}
              color={catColor}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="mc-cat-desc" className="text-[12px] font-semibold text-on-surface">
              Description
            </label>
            <textarea
              id="mc-cat-desc"
              rows={2}
              value={catDesc}
              onChange={(e) => setCatDesc(e.target.value)}
              placeholder="Optional description"
              className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCat}
              className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold"
            >
              {savingCat ? 'Saving...' : 'Save Category'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Sparepart Modal */}
      <Modal
        open={spModalOpen}
        title={editingSp ? 'Edit Sparepart' : 'Add Sparepart'}
        onClose={() => setSpModalOpen(false)}
        maxWidth="max-w-lg"
      >
        <form onSubmit={(e) => void saveSparepart(e)} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="sp-name" className="text-[12px] font-semibold text-on-surface">
              Sparepart Name
            </label>
            <input
              id="sp-name"
              type="text"
              required
              value={spName}
              onChange={(e) => setSpName(e.target.value)}
              placeholder="e.g. Oli Mesin 15W-40"
              className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          <IconPicker
            label="Sparepart Icon"
            modalTitle="Choose sparepart emoji or icon"
            value={spIcon}
            onChange={setSpIcon}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sp-cat" className="text-[12px] font-semibold text-on-surface">
                Category
              </label>
              <select
                id="sp-cat"
                required
                value={spCatId}
                onChange={(e) => setSpCatId(e.target.value)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              >
                <option value="">Select category...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {categories.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSpModalOpen(false);
                    openAddCat();
                  }}
                  className="text-left text-[12px] font-semibold text-on-surface underline underline-offset-2"
                >
                  No categories yet — click here to create one first.
                </button>
              ) : null}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sp-type" className="text-[12px] font-semibold text-on-surface">
                Type
              </label>
              <select
                id="sp-type"
                value={spType}
                onChange={(e) => setSpType(e.target.value as SparepartItemType)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              >
                <option value="liquid">Liquid</option>
                <option value="solid">Solid</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sp-unit" className="text-[12px] font-semibold text-on-surface">
                Unit
              </label>
              <input
                id="sp-unit"
                type="text"
                list="unit-options"
                required
                value={spUnit}
                onChange={(e) => setSpUnit(e.target.value)}
                placeholder="Liter / Pcs / Kg"
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
              />
              <datalist id="unit-options">
                {COMMON_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sp-min" className="text-[12px] font-semibold text-on-surface">
                Minimum Stock
              </label>
              <FormattedNumberInput
                id="sp-min"
                value={spMinStock}
                onValueChange={(canonical) => setSpMinStock(canonical)}
                className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
              />
            </div>
            {!editingSp ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="sp-init" className="text-[12px] font-semibold text-on-surface">
                  Initial Stock
                </label>
                <FormattedNumberInput
                  id="sp-init"
                  value={spInitStock}
                  onValueChange={(canonical) => setSpInitStock(canonical)}
                  className="h-10 px-3 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface tabular-nums"
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="sp-desc" className="text-[12px] font-semibold text-on-surface">
              Description
            </label>
            <textarea
              id="sp-desc"
              rows={2}
              value={spDesc}
              onChange={(e) => setSpDesc(e.target.value)}
              placeholder="Optional technical specification or note"
              className="px-3 py-2 rounded-[10px] border border-outline-strong bg-surface text-[13px] text-on-surface"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSpModalOpen(false)}
              className="h-9 px-4 rounded-[10px] border border-outline-strong text-[13px] font-semibold text-on-surface"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSp}
              className="h-9 px-4 rounded-[10px] bg-primary text-on-primary text-[13px] font-semibold"
            >
              {savingSp ? 'Saving...' : 'Save Sparepart'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        title="Delete Category"
        message={`Delete category "${deleteCatTarget?.name}"? Categories that still have spareparts assigned cannot be deleted.`}
        loading={deleting}
        onConfirm={() => void handleConfirmDeleteCat()}
        onCancel={() => setDeleteCatTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteSpTarget)}
        title="Delete Sparepart"
        message={`Delete sparepart "${deleteSpTarget?.name}"? Historical transaction snapshots will remain preserved.`}
        loading={deleting}
        onConfirm={() => void handleConfirmDeleteSp()}
        onCancel={() => setDeleteSpTarget(null)}
      />
    </div>
  );
}
