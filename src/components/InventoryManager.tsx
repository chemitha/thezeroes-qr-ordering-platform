import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Boxes,
  History,
  Infinity as InfinityIcon,
  Layers,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  InventoryIngredient,
  InventoryLogEntry,
  InventoryUnit,
  MenuItem,
  MenuItemRecipeEntry,
} from '../shared/types';
import { apiRequest } from '../utils/api';
import { IosSheet } from './IosSheet';
import { CustomDropdown } from './ui/CustomDropdown';

interface InventoryManagerProps {
  token: string;
  menuItems: MenuItem[];
  onRefreshWorkspace: () => Promise<void> | void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function InventoryManager({
  token,
  menuItems,
  onRefreshWorkspace,
  onNotice,
  onError,
}: InventoryManagerProps) {
  const [ingredients, setIngredients] = useState<InventoryIngredient[]>([]);
  const [logs, setLogs] = useState<InventoryLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // New / Edit ingredient form
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState<InventoryUnit>('pcs');
  const [ingStock, setIngStock] = useState('');
  const [ingThreshold, setIngThreshold] = useState('10');

  // Adjust / Restock / Waste modal
  const [adjustTarget, setAdjustTarget] = useState<{
    targetType: 'dish' | 'ingredient';
    id: string;
    name: string;
    current: number | null;
    unit: string;
    threshold: number;
  } | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'waste' | 'set'>('add');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustThreshold, setAdjustThreshold] = useState('');
  const [adjustNote, setAdjustNote] = useState('');

  // Recipe editor modal for a dish
  const [recipeDish, setRecipeDish] = useState<MenuItem | null>(null);
  const [recipeDraft, setRecipeDraft] = useState<MenuItemRecipeEntry[]>([]);

  const loadInventory = useCallback(async () => {
    try {
      const res = await apiRequest<{
        ingredients: InventoryIngredient[];
        logs: InventoryLogEntry[];
      }>('/api/tenant/inventory', { token });
      setIngredients(res.ingredients ?? []);
      setLogs(res.logs ?? []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load inventory.');
    } finally {
      setLoading(false);
    }
  }, [token, onError]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const handleAddIngredient = async (e: FormEvent) => {
    e.preventDefault();
    if (!ingName.trim()) return;
    setBusy(true);
    try {
      await apiRequest('/api/tenant/inventory/ingredients', {
        method: 'POST',
        token,
        body: {
          name: ingName.trim(),
          unit: ingUnit,
          currentStock: Number(ingStock) || 0,
          lowStockThreshold: Number(ingThreshold) || 0,
        },
      });
      setIngName('');
      setIngStock('');
      setIngThreshold('10');
      onNotice('Ingredient added to inventory.');
      await loadInventory();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not add ingredient.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteIngredient = async (ing: InventoryIngredient) => {
    setBusy(true);
    try {
      await apiRequest(`/api/tenant/inventory/ingredients/${encodeURIComponent(ing.id)}`, {
        method: 'DELETE',
        token,
      });
      onNotice(`Removed ${ing.name} from inventory.`);
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not remove ingredient.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickDishAdd = async (dish: MenuItem, delta: number) => {
    setBusy(true);
    try {
      await apiRequest('/api/tenant/inventory/adjust', {
        method: 'POST',
        token,
        body: {
          targetType: 'dish',
          targetId: dish.id,
          mode: 'add',
          amount: delta,
          note: `Quick +${delta} restock`,
        },
      });
      onNotice(`Added +${delta} stock to ${dish.name}.`);
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update dish stock.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetDishUnlimited = async (dish: MenuItem) => {
    setBusy(true);
    try {
      await apiRequest('/api/tenant/inventory/adjust', {
        method: 'POST',
        token,
        body: { targetType: 'dish', targetId: dish.id, mode: 'unlimited' },
      });
      onNotice(`${dish.name} set to Unlimited stock.`);
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update dish stock.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAdjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setBusy(true);
    try {
      await apiRequest('/api/tenant/inventory/adjust', {
        method: 'POST',
        token,
        body: {
          targetType: adjustTarget.targetType,
          targetId: adjustTarget.id,
          mode: adjustMode,
          amount: Number(adjustAmount) || 0,
          ...(adjustTarget.targetType === 'dish' && adjustThreshold !== ''
            ? { lowStockThreshold: Number(adjustThreshold) || 0 }
            : {}),
          note: adjustNote.trim() || undefined,
        },
      });
      onNotice(`Updated stock for ${adjustTarget.name}.`);
      setAdjustTarget(null);
      setAdjustAmount('');
      setAdjustNote('');
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not adjust stock.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecipe = async () => {
    if (!recipeDish) return;
    setBusy(true);
    try {
      const clean = recipeDraft.filter((r) => r.ingredientId && r.quantity > 0);
      await apiRequest(`/api/tenant/menu-items/${encodeURIComponent(recipeDish.id)}`, {
        method: 'PATCH',
        token,
        body: { recipe: clean },
      });
      onNotice(`Saved ingredient recipe for ${recipeDish.name}.`);
      setRecipeDish(null);
      await onRefreshWorkspace();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save recipe.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Dish-Level Daily Stock Counters */}
      <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-black flex items-center gap-2">
            <Boxes className="w-4 h-4 text-[#007AFF]" />
            Dish Stock Counters &amp; Auto-86
          </h2>
          <p className="text-xs text-[#3C3C43]/70 mt-0.5">
            Track daily portions for specials, pastries, or bottled drinks. When stock hits 0, the dish automatically marks itself Sold Out (and restores if an order is cancelled). Leave Unlimited for untracked dishes.
          </p>
        </div>

        <div className="divide-y divide-black/6 border border-black/8 rounded-2xl overflow-hidden">
          {menuItems.map((dish) => {
            const tracked = typeof dish.stockCount === 'number';
            const low =
              tracked &&
              (dish.stockCount ?? 0) <= (dish.lowStockThreshold ?? 5);
            const recipeCount = dish.recipe?.length ?? 0;
            return (
              <div
                key={dish.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white hover:bg-[#F2F2F7]/50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-black">{dish.name}</span>
                    {tracked ? (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                          (dish.stockCount ?? 0) === 0
                            ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                            : low
                              ? 'bg-[#FF9500]/15 text-[#C96A00]'
                              : 'bg-[#34C759]/15 text-[#15803D]'
                        }`}
                      >
                        {dish.stockCount} left
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#3C3C43]/70 text-[10px] font-semibold inline-flex items-center gap-1">
                        <InfinityIcon className="w-3 h-3" /> Unlimited
                      </span>
                    )}
                    {recipeCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#007AFF]/10 text-[#007AFF] text-[10px] font-semibold">
                        Recipe ({recipeCount} ing.)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuickDishAdd(dish, 10)}
                    className="h-7 px-2.5 rounded-full bg-[#34C759]/12 hover:bg-[#34C759]/20 text-[#15803D] text-[11px] font-bold cursor-pointer"
                  >
                    +10
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setAdjustTarget({
                        targetType: 'dish',
                        id: dish.id,
                        name: dish.name,
                        current: dish.stockCount ?? null,
                        unit: 'portions',
                        threshold: dish.lowStockThreshold ?? 5,
                      });
                      setAdjustMode('set');
                      setAdjustAmount(String(dish.stockCount ?? 20));
                      setAdjustThreshold(String(dish.lowStockThreshold ?? 5));
                      setAdjustNote('');
                    }}
                    className="h-7 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-[11px] font-semibold cursor-pointer"
                  >
                    Adjust / Waste
                  </button>
                  {tracked && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSetDishUnlimited(dish)}
                      className="h-7 px-2.5 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-[#3C3C43] text-[11px] font-semibold cursor-pointer"
                    >
                      Unlimited
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setRecipeDish(dish);
                      setRecipeDraft(dish.recipe ? [...dish.recipe] : []);
                    }}
                    className="h-7 px-2.5 rounded-full bg-[#007AFF]/10 hover:bg-[#007AFF]/18 text-[#007AFF] text-[11px] font-semibold cursor-pointer"
                  >
                    Recipe ({recipeCount})
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Raw Ingredients (BOM) */}
      <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-black flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#007AFF]" />
            Raw Ingredients &amp; Recipe Stock ({ingredients.length})
          </h2>
          <p className="text-xs text-[#3C3C43]/70 mt-0.5">
            Optional ingredient-level tracking (e.g., Burger Buns, Chicken, Milk, Eggs). Attach ingredients to any dish above using &ldquo;Recipe&rdquo; to auto-deduct on every order.
          </p>
        </div>

        <form onSubmit={handleAddIngredient} className="grid sm:grid-cols-12 gap-2">
          <input
            type="text"
            required
            value={ingName}
            onChange={(e) => setIngName(e.target.value)}
            placeholder="Ingredient (e.g. Chicken, Burger Buns)"
            className="sm:col-span-4 h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs"
          />
          <div className="sm:col-span-2">
            <CustomDropdown
              value={ingUnit}
              onChange={(v) => setIngUnit(v as InventoryUnit)}
              ariaLabel="Ingredient unit"
              options={[
                { value: 'pcs', label: 'pcs' },
                { value: 'g', label: 'g (grams)' },
                { value: 'kg', label: 'kg' },
                { value: 'ml', label: 'ml' },
                { value: 'L', label: 'L (litres)' },
              ]}
            />
          </div>
          <input
            type="number"
            min={0}
            step="any"
            required
            value={ingStock}
            onChange={(e) => setIngStock(e.target.value)}
            placeholder="Starting stock"
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs tabular-nums"
          />
          <input
            type="number"
            min={0}
            step="any"
            value={ingThreshold}
            onChange={(e) => setIngThreshold(e.target.value)}
            placeholder="Low alert at"
            className="sm:col-span-2 h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-xs tabular-nums"
          />
          <button
            type="submit"
            disabled={busy}
            className="sm:col-span-2 h-10 px-3 rounded-full bg-black text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ios-press"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </form>

        {loading ? (
          <div className="py-6 text-center text-xs text-[#3C3C43]/60">Loading ingredients...</div>
        ) : ingredients.length === 0 ? (
          <div className="rounded-2xl bg-[#F2F2F7] p-5 text-center text-xs text-[#3C3C43]/65">
            No raw ingredients added yet. Add countable items like Burger Buns, Patties, or Eggs above.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2.5">
            {ingredients.map((ing) => {
              const isLow = ing.currentStock <= ing.lowStockThreshold;
              return (
                <div
                  key={ing.id}
                  className="rounded-2xl border border-black/8 bg-[#F2F2F7]/50 p-3.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-black truncate">{ing.name}</span>
                      {isLow && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#FF9500]/15 text-[#C96A00] text-[9px] font-bold">
                          <AlertTriangle className="w-2.5 h-2.5" /> Low
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-extrabold text-black tabular-nums mt-0.5">
                      {ing.currentStock} <span className="text-xs font-semibold text-[#3C3C43]/70">{ing.unit}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustTarget({
                          targetType: 'ingredient',
                          id: ing.id,
                          name: ing.name,
                          current: ing.currentStock,
                          unit: ing.unit,
                          threshold: ing.lowStockThreshold,
                        });
                        setAdjustMode('add');
                        setAdjustAmount('');
                        setAdjustThreshold(String(ing.lowStockThreshold));
                        setAdjustNote('');
                      }}
                      className="h-8 px-3 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] text-[11px] font-semibold cursor-pointer"
                    >
                      Restock / Waste
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteIngredient(ing)}
                      className="w-8 h-8 rounded-full hover:bg-[#FF3B30]/12 text-[#3C3C43]/60 hover:text-[#FF3B30] flex items-center justify-center cursor-pointer"
                      aria-label={`Delete ${ing.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Recent Stock & Waste Log */}
      <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-3">
        <h2 className="text-sm font-bold text-black flex items-center gap-2">
          <History className="w-4 h-4 text-[#3C3C43]/70" />
          Recent Stock &amp; Waste Log ({logs.length})
        </h2>
        {logs.length === 0 ? (
          <div className="rounded-xl bg-[#F2F2F7] p-4 text-xs text-[#3C3C43]/65">
            Stock deductions, restocks, and waste logs will appear here automatically.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl bg-[#F2F2F7]/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-black truncate">
                    {log.targetName}{' '}
                    <span className="text-[10px] font-normal text-[#3C3C43]/65">
                      ({log.reason.replace(/_/g, ' ')})
                    </span>
                  </div>
                  <div className="text-[10px] text-[#3C3C43]/65 truncate">
                    {log.note ? `${log.note} · ` : ''}
                    {log.actorName} · {new Date(log.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div
                    className={`font-bold ${
                      log.delta < 0 ? 'text-[#FF3B30]' : log.delta > 0 ? 'text-[#15803D]' : 'text-[#3C3C43]'
                    }`}
                  >
                    {log.delta > 0 ? '+' : ''}
                    {log.delta} {log.unit ?? ''}
                  </div>
                  <div className="text-[10px] text-[#3C3C43]/65">
                    Bal: {log.newBalance === null ? '∞' : `${log.newBalance} ${log.unit ?? ''}`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Adjust / Restock / Waste Modal */}
      <IosSheet
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        ariaLabel="Adjust Stock"
        maxWidthClass="sm:max-w-md"
      >
        {adjustTarget && (
          <form onSubmit={handleSubmitAdjust} className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-black">{adjustTarget.name}</h3>
                <p className="text-xs text-[#3C3C43]/70">
                  Current: {adjustTarget.current === null ? 'Unlimited' : `${adjustTarget.current} ${adjustTarget.unit}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'add', label: '+ Restock' },
                  { id: 'waste', label: '− Waste' },
                  { id: 'set', label: '= Set Exact' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAdjustMode(m.id)}
                  className={`h-9 rounded-xl text-xs font-semibold cursor-pointer ${
                    adjustMode === m.id ? 'bg-black text-white' : 'bg-[#F2F2F7] text-[#3C3C43]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Quantity ({adjustTarget.unit}) *
              </label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm font-bold tabular-nums"
              />
            </div>
            {adjustTarget.targetType === 'dish' && (
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Low-Stock Alert Threshold
                </label>
                <input
                  type="number"
                  min={0}
                  value={adjustThreshold}
                  onChange={(e) => setAdjustThreshold(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm tabular-nums"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Note / Reason (Optional)
              </label>
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="e.g. Morning delivery / Spoiled batch"
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-full bg-black text-white text-xs font-bold cursor-pointer disabled:opacity-50 ios-press"
            >
              {busy ? 'Saving...' : 'Save Stock Adjustment'}
            </button>
          </form>
        )}
      </IosSheet>

      {/* Recipe Builder Sheet */}
      <IosSheet
        open={Boolean(recipeDish)}
        onClose={() => setRecipeDish(null)}
        ariaLabel="Dish Recipe Ingredients"
        maxWidthClass="sm:max-w-md"
      >
        {recipeDish && (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-black">Recipe · {recipeDish.name}</h3>
                <p className="text-xs text-[#3C3C43]/70">
                  Ingredients deducted per 1× ordered
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecipeDish(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {ingredients.length === 0 ? (
              <div className="rounded-xl bg-[#F2F2F7] p-4 text-xs text-[#3C3C43]/70">
                Add at least one Raw Ingredient first, then link it to this dish.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {recipeDraft.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <div className="flex-1">
                      <CustomDropdown
                        value={row.ingredientId}
                        onChange={(val) =>
                          setRecipeDraft((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, ingredientId: val } : r)),
                          )
                        }
                        ariaLabel="Select ingredient"
                        options={ingredients.map((ing) => ({
                          value: ing.id,
                          label: `${ing.name} (${ing.unit})`,
                        }))}
                      />
                    </div>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      value={row.quantity}
                      onChange={(e) =>
                        setRecipeDraft((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, quantity: Number(e.target.value) || 0 } : r,
                          ),
                        )
                      }
                      className="w-24 h-10 px-2.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRecipeDraft((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="w-8 h-8 rounded-full hover:bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setRecipeDraft((prev) => [
                      ...prev,
                      { ingredientId: ingredients[0].id, quantity: 1 },
                    ])
                  }
                  className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Ingredient Row
                </button>
              </div>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveRecipe()}
              className="w-full h-11 rounded-full bg-black text-white text-xs font-bold cursor-pointer disabled:opacity-50 ios-press"
            >
              {busy ? 'Saving Recipe...' : 'Save Recipe'}
            </button>
          </div>
        )}
      </IosSheet>
    </div>
  );
}
