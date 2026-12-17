import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardCopy,
  History,
  Layers,
  Plus,
  Sparkles,
  Sun,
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
import { CountBubble } from './ui/CountBubble';
import { CustomDropdown } from './ui/CustomDropdown';

interface InventoryManagerProps {
  token: string;
  restaurantName?: string;
  menuItems: MenuItem[];
  onRefreshWorkspace: () => Promise<void> | void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const WASTE_REASONS = ['Spilled / Dropped', 'Expired / Spoiled', 'Staff Meal', 'Kitchen Mistake'];

export function InventoryManager({
  token,
  restaurantName = 'Restaurant',
  menuItems,
  onRefreshWorkspace,
  onNotice,
  onError,
}: InventoryManagerProps) {
  const [ingredients, setIngredients] = useState<InventoryIngredient[]>([]);
  const [logs, setLogs] = useState<InventoryLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedList, setCopiedList] = useState(false);
  const [confirmMorningReset, setConfirmMorningReset] = useState(false);

  // New ingredient form
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState<InventoryUnit>('pcs');
  const [ingStock, setIngStock] = useState('');
  const [ingThreshold, setIngThreshold] = useState('10');

  // Dish Stock Sheet state
  const [stockDish, setStockDish] = useState<MenuItem | null>(null);
  const [dishTrackMode, setDishTrackMode] = useState<'unlimited' | 'tracked'>('unlimited');
  const [dishActionTab, setDishActionTab] = useState<'add' | 'waste' | 'set'>('set');
  const [dishAmount, setDishAmount] = useState('20');
  const [dishThreshold, setDishThreshold] = useState('5');
  const [dishParLevel, setDishParLevel] = useState('');
  const [dishNote, setDishNote] = useState('');

  // Ingredient Restock / Waste Sheet state
  const [adjustIng, setAdjustIng] = useState<InventoryIngredient | null>(null);
  const [ingActionTab, setIngActionTab] = useState<'add' | 'waste' | 'set'>('add');
  const [ingAdjustAmount, setIngAdjustAmount] = useState('');
  const [ingAdjustNote, setIngAdjustNote] = useState('');

  // Recipe Sheet state
  const [recipeDish, setRecipeDish] = useState<MenuItem | null>(null);
  const [recipeDraft, setRecipeDraft] = useState<MenuItemRecipeEntry[]>([]);
  const [quickIngOpen, setQuickIngOpen] = useState(false);
  const [quickIngName, setQuickIngName] = useState('');
  const [quickIngUnit, setQuickIngUnit] = useState<InventoryUnit>('pcs');
  const [quickIngStock, setQuickIngStock] = useState('50');
  const [quickIngError, setQuickIngError] = useState<string | null>(null);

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

  const ingredientMap = useMemo(() => {
    const map = new Map<string, InventoryIngredient>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  // Compute how many portions a dish can make from its linked recipe ingredients
  const computeRecipeCapacity = useCallback(
    (dish: MenuItem): { portions: number; bottleneck: string } | null => {
      if (!dish.recipe || dish.recipe.length === 0) return null;
      let minPortions = Number.POSITIVE_INFINITY;
      let bottleneck = '';
      for (const r of dish.recipe) {
        const ing = ingredientMap.get(r.ingredientId);
        if (!ing || r.quantity <= 0) continue;
        const canMake = Math.floor(ing.currentStock / r.quantity);
        if (canMake < minPortions) {
          minPortions = canMake;
          bottleneck = ing.name;
        }
      }
      if (!Number.isFinite(minPortions)) return null;
      return { portions: minPortions, bottleneck };
    },
    [ingredientMap],
  );

  // Health summary for the top Grandma-friendly status strip
  const healthSummary = useMemo(() => {
    const lowItems: string[] = [];
    const outItems: string[] = [];
    let parCount = 0;

    for (const d of menuItems) {
      if (typeof d.dailyParLevel === 'number' && d.dailyParLevel > 0) parCount += 1;
      if (typeof d.stockCount === 'number') {
        if (d.stockCount <= 0) {
          outItems.push(`${d.name} (0 left)`);
        } else if (d.stockCount <= (d.lowStockThreshold ?? 5)) {
          lowItems.push(`${d.name} (${d.stockCount} left)`);
        }
      }
    }
    for (const ing of ingredients) {
      if (ing.currentStock <= 0) {
        outItems.push(`${ing.name} (0 ${ing.unit})`);
      } else if (ing.currentStock <= ing.lowStockThreshold) {
        lowItems.push(`${ing.name} (${ing.currentStock} ${ing.unit} left)`);
      }
    }
    return { lowItems, outItems, parCount };
  }, [menuItems, ingredients]);

  const handleCopyShoppingList = async () => {
    const lines = [
      `Shopping List — ${restaurantName}`,
      ...(healthSummary.outItems.length > 0
        ? ['', 'OUT OF STOCK:', ...healthSummary.outItems.map((x) => `• ${x}`)]
        : []),
      ...(healthSummary.lowItems.length > 0
        ? ['', 'RUNNING LOW:', ...healthSummary.lowItems.map((x) => `• ${x}`)]
        : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedList(true);
      onNotice('Shopping list copied — paste straight into WhatsApp!');
      window.setTimeout(() => setCopiedList(false), 2500);
    } catch {
      onError('Could not copy to clipboard.');
    }
  };

  const handleMorningReset = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ updatedCount: number }>('/api/tenant/inventory/morning-reset', {
        method: 'POST',
        token,
      });
      setConfirmMorningReset(false);
      onNotice(`Morning Prep Reset complete — ${res.updatedCount} dish(es) refilled to daily target.`);
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Morning Prep Reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const openDishStockSheet = (dish: MenuItem) => {
    const isTracked = typeof dish.stockCount === 'number';
    setStockDish(dish);
    setDishTrackMode(isTracked ? 'tracked' : 'unlimited');
    setDishActionTab(isTracked ? 'add' : 'set');
    setDishAmount(isTracked ? '' : String(dish.dailyParLevel ?? 20));
    setDishThreshold(String(dish.lowStockThreshold ?? 5));
    setDishParLevel(dish.dailyParLevel ? String(dish.dailyParLevel) : '');
    setDishNote('');
  };

  const handleSaveDishStock = async (e: FormEvent) => {
    e.preventDefault();
    if (!stockDish) return;
    setBusy(true);
    try {
      if (dishTrackMode === 'unlimited') {
        await apiRequest('/api/tenant/inventory/adjust', {
          method: 'POST',
          token,
          body: {
            targetType: 'dish',
            targetId: stockDish.id,
            mode: 'unlimited',
            dailyParLevel: null,
          },
        });
        onNotice(`${stockDish.name} set to Always Available.`);
      } else {
        const wasTracked = typeof stockDish.stockCount === 'number';
        const effectiveMode = wasTracked ? dishActionTab : 'set';
        await apiRequest('/api/tenant/inventory/adjust', {
          method: 'POST',
          token,
          body: {
            targetType: 'dish',
            targetId: stockDish.id,
            mode: effectiveMode,
            amount: Number(dishAmount) || 0,
            lowStockThreshold: Number(dishThreshold) || 0,
            dailyParLevel: dishParLevel.trim() ? Number(dishParLevel) || null : null,
            note: dishNote.trim() || undefined,
          },
        });
        onNotice(`Stock updated for ${stockDish.name}.`);
      }
      setStockDish(null);
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update dish stock.');
    } finally {
      setBusy(false);
    }
  };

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
      onNotice('Ingredient added.');
      await loadInventory();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not add ingredient.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickCreateAndLinkIngredient = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickIngName.trim()) return;
    setQuickIngError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ ingredient: InventoryIngredient }>(
        '/api/tenant/inventory/ingredients',
        {
          method: 'POST',
          token,
          body: {
            name: quickIngName.trim(),
            unit: quickIngUnit,
            currentStock: Number(quickIngStock) || 0,
            lowStockThreshold: 10,
          },
        },
      );
      await loadInventory();
      setRecipeDraft((prev) => [
        ...prev,
        { ingredientId: res.ingredient.id, quantity: 1 },
      ]);
      setQuickIngName('');
      setQuickIngStock('50');
      setQuickIngError(null);
      setQuickIngOpen(false);
      onNotice(`Created "${res.ingredient.name}" and added it to this recipe.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create ingredient.';
      setQuickIngError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveIngredientAdjust = async (e: FormEvent) => {
    e.preventDefault();
    if (!adjustIng) return;
    setBusy(true);
    try {
      await apiRequest('/api/tenant/inventory/adjust', {
        method: 'POST',
        token,
        body: {
          targetType: 'ingredient',
          targetId: adjustIng.id,
          mode: ingActionTab,
          amount: Number(ingAdjustAmount) || 0,
          note: ingAdjustNote.trim() || undefined,
        },
      });
      onNotice(`Updated ${adjustIng.name} stock.`);
      setAdjustIng(null);
      setIngAdjustAmount('');
      setIngAdjustNote('');
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not update ingredient.');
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
      onNotice(`Removed ${ing.name}.`);
      await Promise.all([loadInventory(), onRefreshWorkspace()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not remove ingredient.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecipe = async () => {
    if (!recipeDish) return;
    setBusy(true);
    try {
      const seen = new Set<string>();
      const clean = recipeDraft.filter((r) => {
        if (!r.ingredientId || r.quantity <= 0 || seen.has(r.ingredientId)) return false;
        seen.add(r.ingredientId);
        return true;
      });
      await apiRequest(`/api/tenant/menu-items/${encodeURIComponent(recipeDish.id)}`, {
        method: 'PATCH',
        token,
        body: { recipe: clean },
      });
      onNotice(`Saved recipe for ${recipeDish.name}.`);
      setRecipeDish(null);
      await onRefreshWorkspace();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save recipe.');
    } finally {
      setBusy(false);
    }
  };

  const usedIngredientIds = new Set(recipeDraft.map((r) => r.ingredientId));
  const remainingIngredients = ingredients.filter((i) => !usedIngredientIds.has(i.id));

  return (
    <div className="space-y-6">
      {/* 0. Grandma-Friendly Health Summary + 1-Tap Automations */}
      <div className="bg-white border border-black/8 rounded-[22px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              healthSummary.outItems.length > 0
                ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                : healthSummary.lowItems.length > 0
                  ? 'bg-[#FF9500]/15 text-[#C96A00]'
                  : 'bg-[#34C759]/15 text-[#15803D]'
            }`}
          >
            {healthSummary.outItems.length > 0 || healthSummary.lowItems.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <CheckCircle2 className="w-5 h-5" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-bold text-black">
              {healthSummary.outItems.length > 0
                ? `${healthSummary.outItems.length} Out of Stock · ${healthSummary.lowItems.length} Running Low`
                : healthSummary.lowItems.length > 0
                  ? `${healthSummary.lowItems.length} Item(s) Running Low`
                  : 'Everything is Well-Stocked'}
            </h2>
            <p className="text-xs text-[#3C3C43]/70 mt-0.5">
              {healthSummary.outItems.length > 0 || healthSummary.lowItems.length > 0
                ? 'Copy a ready-made shopping list for WhatsApp, or tap any item below to restock.'
                : 'Orders automatically deduct tracked dishes & ingredients and restore stock if cancelled.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {(healthSummary.outItems.length > 0 || healthSummary.lowItems.length > 0) && (
            <button
              type="button"
              onClick={() => void handleCopyShoppingList()}
              className="h-9 px-3.5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
            >
              {copiedList ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
              {copiedList ? 'Copied for WhatsApp!' : 'Copy Shopping List'}
            </button>
          )}
          {healthSummary.parCount > 0 && !confirmMorningReset && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmMorningReset(true)}
              className="h-9 px-3.5 rounded-full bg-[#34C759]/15 hover:bg-[#34C759]/25 text-[#15803D] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ios-press"
            >
              <Sun className="w-3.5 h-3.5" />
              Morning Prep Reset
              <CountBubble count={healthSummary.parCount} tone="green" />
            </button>
          )}
          {confirmMorningReset && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMorningReset()}
                className="h-9 px-3.5 rounded-full bg-[#34C759] text-white text-xs font-bold cursor-pointer"
              >
                {busy ? 'Resetting...' : 'Confirm Refill All'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmMorningReset(false)}
                className="h-9 px-3 rounded-full bg-[#F2F2F7] text-black text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 1. Dishes & Daily Portions */}
      <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-black flex items-center gap-2">
            <Boxes className="w-4 h-4 text-[#007AFF]" />
            Menu Dishes &amp; Daily Stock
          </h2>
          <p className="text-xs text-[#3C3C43]/70 mt-0.5">
            Tap <strong>Stock</strong> to count daily portions (great for pastries, specials &amp; drinks) or <strong>Recipe</strong> to link kitchen ingredients.
          </p>
        </div>

        <div className="divide-y divide-black/6 border border-black/8 rounded-2xl overflow-hidden">
          {menuItems.map((dish) => {
            const tracked = typeof dish.stockCount === 'number';
            const low = tracked && (dish.stockCount ?? 0) <= (dish.lowStockThreshold ?? 5);
            const recipeCap = computeRecipeCapacity(dish);
            const recipeCount = dish.recipe?.length ?? 0;

            return (
              <div
                key={dish.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white hover:bg-[#F2F2F7]/50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-black">{dish.name}</span>
                    {tracked ? (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                          (dish.stockCount ?? 0) === 0
                            ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                            : low
                              ? 'bg-[#FF9500]/15 text-[#C96A00]'
                              : 'bg-[#34C759]/15 text-[#15803D]'
                        }`}
                      >
                        {(dish.stockCount ?? 0) === 0 ? 'Out of Stock' : `${dish.stockCount} left`}
                      </span>
                    ) : recipeCap !== null ? (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                          recipeCap.portions === 0
                            ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                            : recipeCap.portions <= 5
                              ? 'bg-[#FF9500]/15 text-[#C96A00]'
                              : 'bg-[#34C759]/15 text-[#15803D]'
                        }`}
                      >
                        {recipeCap.portions === 0
                          ? `Out of ${recipeCap.bottleneck}`
                          : `Can make ~${recipeCap.portions}`}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-[#3C3C43]/75 text-[11px] font-semibold">
                        Always Available
                      </span>
                    )}
                    {typeof dish.dailyParLevel === 'number' && dish.dailyParLevel > 0 && (
                      <span className="text-[10px] text-[#3C3C43]/60 font-medium">
                        · Daily target: {dish.dailyParLevel}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openDishStockSheet(dish)}
                    className="h-8 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold cursor-pointer ios-press"
                  >
                    {tracked ? 'Update Stock' : 'Set Stock'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecipeDish(dish);
                      setRecipeDraft(dish.recipe ? [...dish.recipe] : []);
                      setQuickIngOpen(false);
                    }}
                    className="h-8 px-3.5 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                  >
                    {recipeCount > 0 ? (
                      <>
                        Recipe <CountBubble count={recipeCount} tone="blue" />
                      </>
                    ) : (
                      '+ Recipe'
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Kitchen Ingredients (Raw Materials) */}
      <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-black flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#007AFF]" />
            Kitchen Ingredients
            <CountBubble count={ingredients.length} tone="blue" />
          </h2>
          <p className="text-xs text-[#3C3C43]/70 mt-0.5">
            Track countable kitchen supplies (Ice, Burger Buns, Eggs, Milk, Chicken). When an ingredient hits 0, linked dishes automatically mark Sold Out — and come right back when you restock!
          </p>
        </div>

        <form onSubmit={handleAddIngredient} className="grid sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-semibold text-[#3C3C43]/80 mb-1">
              Ingredient Name *
            </label>
            <input
              type="text"
              required
              value={ingName}
              onChange={(e) => setIngName(e.target.value)}
              placeholder="e.g. Ice, Milk, Burger Buns"
              className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-[#3C3C43]/80 mb-1">Unit</label>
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
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-[#3C3C43]/80 mb-1">
              Starting Qty *
            </label>
            <input
              type="number"
              min={0}
              step="any"
              required
              value={ingStock}
              onChange={(e) => setIngStock(e.target.value)}
              placeholder="e.g. 50"
              className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-[#3C3C43]/80 mb-1">
              Warn Below
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={ingThreshold}
              onChange={(e) => setIngThreshold(e.target.value)}
              placeholder="10"
              className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black tabular-nums"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="sm:col-span-2 h-10 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ios-press"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </form>

        {loading ? (
          <div className="py-6 text-center text-xs text-[#3C3C43]/60">Loading ingredients...</div>
        ) : ingredients.length === 0 ? (
          <div className="rounded-2xl bg-[#F2F2F7] p-5 text-center text-xs text-[#3C3C43]/70">
            No kitchen ingredients added yet. Add one above or create it directly inside a dish&apos;s Recipe.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {ingredients.map((ing) => {
              const isOut = ing.currentStock <= 0;
              const isLow = !isOut && ing.currentStock <= ing.lowStockThreshold;
              return (
                <div
                  key={ing.id}
                  className="rounded-2xl border border-black/8 bg-[#F2F2F7] p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-bold text-black truncate">{ing.name}</span>
                      {isOut ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FF3B30]/15 text-[#FF3B30] text-[10px] font-bold">
                          Out
                        </span>
                      ) : isLow ? (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FF9500]/15 text-[#C96A00] text-[10px] font-bold">
                          Low
                        </span>
                      ) : null}
                    </div>
                    <div className="text-base font-extrabold text-black tabular-nums mt-0.5">
                      {ing.currentStock}{' '}
                      <span className="text-xs font-semibold text-[#3C3C43]/70">{ing.unit}</span>
                    </div>
                    <div className="text-[10px] text-[#3C3C43]/60">
                      Alert below {ing.lowStockThreshold} {ing.unit}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustIng(ing);
                        setIngActionTab('add');
                        setIngAdjustAmount('');
                        setIngAdjustNote('');
                      }}
                      className="h-8 px-3 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer ios-press"
                    >
                      Restock
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteIngredient(ing)}
                      className="w-8 h-8 rounded-full hover:bg-[#FF3B30]/15 text-[#3C3C43]/65 hover:text-[#FF3B30] flex items-center justify-center cursor-pointer"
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
          Recent Stock &amp; Waste Log
          <CountBubble count={logs.length} />
        </h2>
        {logs.length === 0 ? (
          <div className="rounded-xl bg-[#F2F2F7] p-4 text-xs text-[#3C3C43]/65">
            Stock changes, sales deductions, and waste logs will appear here automatically.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl bg-[#F2F2F7] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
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
                    Now: {log.newBalance === null ? 'Always Available' : `${log.newBalance} ${log.unit ?? ''}`}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Dish Stock Sheet (Grandma-Friendly!) */}
      <IosSheet
        open={Boolean(stockDish)}
        onClose={() => setStockDish(null)}
        ariaLabel="Dish Stock Settings"
        maxWidthClass="sm:max-w-md"
      >
        {stockDish && (
          <form onSubmit={handleSaveDishStock} className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-black">{stockDish.name}</h3>
                <p className="text-xs text-[#3C3C43]/70">
                  Currently:{' '}
                  <strong>
                    {typeof stockDish.stockCount === 'number'
                      ? `${stockDish.stockCount} portions left`
                      : 'Always Available'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockDish(null)}
                aria-label="Close dish stock modal"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Simple 2-Choice Mode Switch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDishTrackMode('unlimited')}
                className={`h-10 rounded-xl text-xs font-bold cursor-pointer transition ${
                  dishTrackMode === 'unlimited'
                    ? 'bg-[#007AFF] text-white'
                    : 'bg-[#F2F2F7] text-[#3C3C43]'
                }`}
              >
                Always Available
              </button>
              <button
                type="button"
                onClick={() => setDishTrackMode('tracked')}
                className={`h-10 rounded-xl text-xs font-bold cursor-pointer transition ${
                  dishTrackMode === 'tracked'
                    ? 'bg-[#007AFF] text-white'
                    : 'bg-[#F2F2F7] text-[#3C3C43]'
                }`}
              >
                Count Daily Portions
              </button>
            </div>

            {dishTrackMode === 'unlimited' ? (
              <div className="rounded-2xl bg-[#F2F2F7] p-4 text-xs text-[#3C3C43]/80 leading-relaxed">
                This dish will stay available all day (unless you manually toggle Sold Out or a linked Recipe ingredient runs out).
              </div>
            ) : (
              <div className="space-y-3.5">
                {typeof stockDish.stockCount === 'number' && (
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDishActionTab('add')}
                      className={`h-9 rounded-xl text-xs font-bold cursor-pointer transition ${
                        dishActionTab === 'add'
                          ? 'bg-[#34C759] text-white'
                          : 'bg-[#F2F2F7] text-[#3C3C43]'
                      }`}
                    >
                      + Add More
                    </button>
                    <button
                      type="button"
                      onClick={() => setDishActionTab('waste')}
                      className={`h-9 rounded-xl text-xs font-bold cursor-pointer transition ${
                        dishActionTab === 'waste'
                          ? 'bg-[#FF3B30] text-white'
                          : 'bg-[#F2F2F7] text-[#3C3C43]'
                      }`}
                    >
                      − Log Waste
                    </button>
                    <button
                      type="button"
                      onClick={() => setDishActionTab('set')}
                      className={`h-9 rounded-xl text-xs font-bold cursor-pointer transition ${
                        dishActionTab === 'set'
                          ? 'bg-[#007AFF] text-white'
                          : 'bg-[#F2F2F7] text-[#3C3C43]'
                      }`}
                    >
                      = Set Total
                    </button>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                    {typeof stockDish.stockCount !== 'number' || dishActionTab === 'set'
                      ? 'How many portions do you have right now? *'
                      : dishActionTab === 'add'
                        ? 'How many portions to add? *'
                        : 'How many portions were wasted/spoiled? *'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={dishAmount}
                    onChange={(e) => setDishAmount(e.target.value)}
                    placeholder="e.g. 20"
                    className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/10 text-sm font-bold text-black tabular-nums"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {[5, 10, 20, 30, 50].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setDishAmount(String(n))}
                        className="h-7 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[11px] font-bold text-black cursor-pointer"
                      >
                        {dishActionTab === 'add' ? `+${n}` : n}
                      </button>
                    ))}
                  </div>
                </div>

                {typeof stockDish.stockCount === 'number' && dishActionTab === 'waste' && (
                  <div className="flex flex-wrap gap-1.5">
                    {WASTE_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setDishNote(r)}
                        className={`h-7 px-2.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                          dishNote === r
                            ? 'bg-[#FF3B30] text-white'
                            : 'bg-[#F2F2F7] text-[#3C3C43]'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                      Warn me when below
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={dishThreshold}
                      onChange={(e) => setDishThreshold(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                      Daily Morning Target
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={dishParLevel}
                      onChange={(e) => setDishParLevel(e.target.value)}
                      placeholder="Optional (e.g. 20)"
                      className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black tabular-nums"
                    />
                  </div>
                </div>

                <input
                  type="text"
                  value={dishNote}
                  onChange={(e) => setDishNote(e.target.value)}
                  placeholder="Optional note (e.g. Fresh morning batch)"
                  className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold cursor-pointer disabled:opacity-50 ios-press"
            >
              {busy ? 'Saving...' : 'Save Stock'}
            </button>
          </form>
        )}
      </IosSheet>

      {/* Ingredient Restock / Waste Sheet (High-Contrast Dark-Safe!) */}
      <IosSheet
        open={Boolean(adjustIng)}
        onClose={() => setAdjustIng(null)}
        ariaLabel="Restock or Log Ingredient Waste"
        maxWidthClass="sm:max-w-md"
      >
        {adjustIng && (
          <form onSubmit={handleSaveIngredientAdjust} className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-black">{adjustIng.name}</h3>
                <p className="text-xs text-[#3C3C43]/70">
                  Current stock: <strong>{adjustIng.currentStock} {adjustIng.unit}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustIng(null)}
                aria-label="Close ingredient stock modal"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setIngActionTab('add')}
                className={`h-9 rounded-xl text-xs font-bold cursor-pointer transition ${
                  ingActionTab === 'add' ? 'bg-[#34C759] text-white' : 'bg-[#F2F2F7] text-[#3C3C43]'
                }`}
              >
                + Restock
              </button>
              <button
                type="button"
                onClick={() => setIngActionTab('waste')}
                className={`h-9 rounded-xl text-xs font-bold cursor-pointer transition ${
                  ingActionTab === 'waste' ? 'bg-[#FF3B30] text-white' : 'bg-[#F2F2F7] text-[#3C3C43]'
                }`}
              >
                − Waste
              </button>
              <button
                type="button"
                onClick={() => setIngActionTab('set')}
                className={`h-9 rounded-xl text-xs font-bold cursor-pointer transition ${
                  ingActionTab === 'set' ? 'bg-[#007AFF] text-white' : 'bg-[#F2F2F7] text-[#3C3C43]'
                }`}
              >
                = Set Exact
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Quantity ({adjustIng.unit}) *
              </label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={ingAdjustAmount}
                onChange={(e) => setIngAdjustAmount(e.target.value)}
                placeholder={`Enter ${adjustIng.unit}`}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/10 text-sm font-bold text-black tabular-nums"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {[5, 10, 25, 50, 100].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setIngAdjustAmount(String(n))}
                    className="h-7 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[11px] font-bold text-black cursor-pointer"
                  >
                    {ingActionTab === 'add' ? `+${n}` : n} {adjustIng.unit}
                  </button>
                ))}
              </div>
            </div>

            {ingActionTab === 'waste' && (
              <div className="flex flex-wrap gap-1.5">
                {WASTE_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setIngAdjustNote(r)}
                    className={`h-7 px-2.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                      ingAdjustNote === r
                        ? 'bg-[#FF3B30] text-white'
                        : 'bg-[#F2F2F7] text-[#3C3C43]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Note / Reason (Optional)
              </label>
              <input
                type="text"
                value={ingAdjustNote}
                onChange={(e) => setIngAdjustNote(e.target.value)}
                placeholder="e.g. Morning market delivery / Spoiled batch"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className={`w-full h-11 rounded-full text-white text-xs font-bold cursor-pointer disabled:opacity-50 ios-press ${
                ingActionTab === 'waste'
                  ? 'bg-[#FF3B30] hover:bg-[#E0352B]'
                  : ingActionTab === 'add'
                    ? 'bg-[#34C759] hover:bg-[#2DB34E]'
                    : 'bg-[#007AFF] hover:bg-[#0066D6]'
              }`}
            >
              {busy
                ? 'Saving...'
                : ingActionTab === 'add'
                  ? 'Add to Stock'
                  : ingActionTab === 'waste'
                    ? 'Record Waste'
                    : 'Save Exact Stock'}
            </button>
          </form>
        )}
      </IosSheet>

      {/* Bug-Free Recipe Sheet (No Duplicates + 1-Tap Suggestions + Inline Quick-Add) */}
      <IosSheet
        open={Boolean(recipeDish)}
        onClose={() => setRecipeDish(null)}
        ariaLabel="Dish Recipe Ingredients"
        maxWidthClass="sm:max-w-md"
      >
        {recipeDish && (
          <div className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-black">Recipe · {recipeDish.name}</h3>
                <p className="text-xs text-[#3C3C43]/70">
                  Used per 1× ordered (auto-deducted on every sale)
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRecipeDish(null);
                  setQuickIngError(null);
                }}
                aria-label="Close recipe modal"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1-Tap Suggestions from dish.ingredients[] */}
            {recipeDish.ingredients && recipeDish.ingredients.length > 0 && (
              <div className="rounded-2xl bg-[#007AFF]/[0.08] border border-[#007AFF]/20 p-3 space-y-1.5">
                <div className="text-[11px] font-bold text-[#007AFF] inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> Quick-add from dish description
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {recipeDish.ingredients.map((sugName) => {
                    const matched = ingredients.find(
                      (i) => i.name.toLowerCase() === sugName.toLowerCase(),
                    );
                    const alreadyLinked = matched && usedIngredientIds.has(matched.id);
                    return (
                      <button
                        key={sugName}
                        type="button"
                        disabled={Boolean(alreadyLinked)}
                        onClick={() => {
                          if (matched) {
                            setRecipeDraft((prev) => [
                              ...prev,
                              { ingredientId: matched.id, quantity: 1 },
                            ]);
                          } else {
                            setQuickIngName(sugName);
                            setQuickIngOpen(true);
                          }
                        }}
                        className={`h-7 px-2.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                          alreadyLinked
                            ? 'bg-[#34C759]/15 text-[#15803D] cursor-default'
                            : 'bg-white border border-black/10 text-black hover:bg-[#F2F2F7]'
                        }`}
                      >
                        {alreadyLinked ? `✓ ${sugName}` : matched ? `+ Link ${sugName}` : `+ Create ${sugName}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Linked Ingredient Rows (Zero Duplicates Possible!) */}
            <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {recipeDraft.length === 0 ? (
                <div className="rounded-xl bg-[#F2F2F7] p-4 text-xs text-[#3C3C43]/70 text-center">
                  No ingredients linked yet. Add one below so stock updates automatically on every order.
                </div>
              ) : (
                recipeDraft.map((row, idx) => {
                  const rowOptions = ingredients.filter(
                    (ing) => ing.id === row.ingredientId || !usedIngredientIds.has(ing.id),
                  );
                  return (
                    <div key={row.ingredientId} className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <CustomDropdown
                          value={row.ingredientId}
                          onChange={(val) =>
                            setRecipeDraft((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, ingredientId: val } : r)),
                            )
                          }
                          ariaLabel="Select ingredient"
                          options={rowOptions.map((ing) => ({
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
                        className="w-20 h-10 px-2.5 rounded-xl bg-[#F2F2F7] border border-black/10 text-xs font-bold text-black tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => setRecipeDraft((prev) => prev.filter((_, i) => i !== idx))}
                        className="w-8 h-8 rounded-full hover:bg-[#FF3B30]/15 text-[#FF3B30] flex items-center justify-center cursor-pointer shrink-0"
                        aria-label="Remove row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Add Existing or Create New Ingredient inline */}
            <div className="flex flex-wrap items-center gap-2">
              {remainingIngredients.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setRecipeDraft((prev) => [
                      ...prev,
                      { ingredientId: remainingIngredients[0].id, quantity: 1 },
                    ])
                  }
                  className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Existing Ingredient
                </button>
              )}
              <button
                type="button"
                onClick={() => setQuickIngOpen((v) => !v)}
                className="h-8 px-3 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create New Ingredient
              </button>
            </div>

            {quickIngOpen && (
              <form
                onSubmit={handleQuickCreateAndLinkIngredient}
                className="rounded-2xl bg-[#F2F2F7] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-black">
                    Quick-Create &amp; Link Ingredient
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickIngOpen(false);
                      setQuickIngName('');
                      setQuickIngError(null);
                    }}
                    aria-label="Cancel quick-create ingredient"
                    className="w-6 h-6 rounded-full bg-black/8 hover:bg-black/15 flex items-center justify-center text-[#3C3C43] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {quickIngError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FF3B30]/10 border border-[#FF3B30]/25 px-3 py-2 text-[11px] font-semibold text-[#D70015]"
                  >
                    {quickIngError}
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={quickIngName}
                    onChange={(e) => {
                      setQuickIngName(e.target.value);
                      if (quickIngError) setQuickIngError(null);
                    }}
                    placeholder="Name (e.g. Milk)"
                    className="col-span-2 h-9 px-3 rounded-xl bg-white border border-black/10 text-xs text-black"
                  />
                  <CustomDropdown
                    value={quickIngUnit}
                    onChange={(v) => setQuickIngUnit(v as InventoryUnit)}
                    ariaLabel="Unit"
                    options={[
                      { value: 'pcs', label: 'pcs' },
                      { value: 'g', label: 'g' },
                      { value: 'ml', label: 'ml' },
                      { value: 'kg', label: 'kg' },
                      { value: 'L', label: 'L' },
                    ]}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={quickIngStock}
                    onChange={(e) => setQuickIngStock(e.target.value)}
                    placeholder="Current stock"
                    className="flex-1 h-9 px-3 rounded-xl bg-white border border-black/10 text-xs text-black tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-9 px-4 rounded-full bg-[#007AFF] text-white text-xs font-bold cursor-pointer"
                  >
                    Create &amp; Add
                  </button>
                </div>
              </form>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveRecipe()}
              className="w-full h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold cursor-pointer disabled:opacity-50 ios-press"
            >
              {busy ? 'Saving Recipe...' : 'Save Recipe'}
            </button>
          </div>
        )}
      </IosSheet>
    </div>
  );
}
