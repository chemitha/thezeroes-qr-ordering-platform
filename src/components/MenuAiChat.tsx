import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, ChevronRight, RotateCcw, Sparkles, X } from 'lucide-react';
import { formatLkr, pickLocalizedText } from '../shared/orderLogic';
import type { Category, Language, MenuItem } from '../shared/types';
import { apiRequest } from '../utils/api';
import { DishVisual } from './DishVisual';
import { IosSheet } from './IosSheet';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedItems?: MenuItem[];
  suggestedCategory?: Category | null;
}

interface MenuAiChatProps {
  open: boolean;
  onClose: () => void;
  slug: string;
  tableCode: string;
  restaurantName: string;
  lang: Language;
  menuItems: MenuItem[];
  categories: Category[];
  onSelectItem: (item: MenuItem) => void;
  onSelectCategory: (categoryId: string) => void;
}

function extractSessionSummary(messages: ChatMessage[]): string {
  let name = '';
  const allergies = new Set<string>();
  const preferences = new Set<string>();
  const dislikes = new Set<string>();
  let budget = '';

  for (const m of messages) {
    if (m.role !== 'user') continue;
    const text = m.content.trim();
    const lower = text.toLowerCase();

    const nameMatch = text.match(/\b(?:i'?m|i am|my name is|call me)\s+([A-Za-z][a-z]{1,20})\b/i);
    if (nameMatch) {
      const candidate = nameMatch[1];
      if (!/^(allergic|looking|hungry|trying|here|just|not|really|mildly|very|having|from|at|a|an|the|so|too)$/i.test(candidate)) {
        name = candidate.charAt(0).toUpperCase() + candidate.slice(1).toLowerCase();
      }
    }

    const allergyMatch = lower.match(/(?:allergic to|allergy to|intolerant to)\s+([a-z\s]{2,25}?)(?:[.,!?;]|$|\s+(?:and|but|so|can|please|btw)\b)/i);
    if (allergyMatch) {
      allergies.add(allergyMatch[1].trim());
    }
    const dairyMatch = lower.match(/\b(dairy|peanut|peanuts|nut|nuts|gluten|shellfish|egg|eggs|soy|lactose)\s+allerg/i);
    if (dairyMatch) {
      allergies.add(dairyMatch[1].trim());
    }

    const dislikeMatch = lower.match(/(?:don'?t like|do not like|hate|avoid|no)\s+([a-z\s]{2,20}?)(?:[.,!?;]|$|\s+(?:and|but|so|because|please)\b)/i);
    if (dislikeMatch) {
      const item = dislikeMatch[1].trim();
      if (!/^(thanks|thank you|worries|problem|idea|allerg)$/i.test(item)) {
        dislikes.add(item);
      }
    }

    const budgetMatch = lower.match(/(?:under|below|less than|only have|budget(?: of)?)\s*(?:lkr|rs\.?)?\s*(\d{2,6})/i);
    if (budgetMatch) {
      budget = `LKR ${budgetMatch[1]}`;
    }

    for (const tag of ['vegan', 'vegetarian', 'halal', 'spicy', 'sweet', 'gluten-free']) {
      if (lower.includes(tag) && !lower.includes(`not ${tag}`) && !lower.includes(`no ${tag}`)) {
        preferences.add(tag);
      }
    }
  }

  const parts: string[] = [];
  if (name) parts.push(`Name: ${name}`);
  if (allergies.size > 0) parts.push(`Allergies: ${Array.from(allergies).slice(0, 4).join(', ')}`);
  if (dislikes.size > 0) parts.push(`Dislikes/avoid: ${Array.from(dislikes).slice(0, 4).join(', ')}`);
  if (preferences.size > 0) parts.push(`Preferences: ${Array.from(preferences).slice(0, 4).join(', ')}`);
  if (budget) parts.push(`Budget: under ${budget}`);
  return parts.join('; ').slice(0, 240);
}

const PROMPT_SUGGESTIONS = [
  'What is vegetarian or vegan?',
  'Best drinks under LKR 1,000?',
  'What are your fastest dishes?',
  'Show me spicy Sri Lankan mains',
];

function buildLocalFallbackReply(
  query: string,
  restaurantName: string,
  menuItems: MenuItem[],
  categories: Category[],
): { reply: string; suggestedItems: MenuItem[]; suggestedCategory: Category | null } {
  const q = query.toLowerCase();
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  const matchedItems = menuItems
    .filter((item) => {
      if (item.soldOut) return false;
      const haystack = [
        item.name,
        item.description,
        ...(item.ingredients ?? []),
        ...(item.dietaryTags ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return words.some((w) => haystack.includes(w));
    })
    .slice(0, 3);

  const matchedCat =
    categories.find((c) => words.some((w) => c.name.toLowerCase().includes(w))) ?? null;

  return {
    reply:
      matchedItems.length > 0
        ? `Here are the best matches from ${restaurantName}:`
        : `I couldn't find an exact match for "${query}". Try asking about Coffee, Hoppers, Kottu, or Vegetarian dishes.`,
    suggestedItems: matchedItems,
    suggestedCategory: matchedCat,
  };
}

/**
 * shadcn-chatbot-kit inspired AI Menu Navigator with PromptSuggestions,
 * animated ChatMessages, typing indicator, and auto-expanding multi-line input.
 */
export function MenuAiChat({
  open,
  onClose,
  slug,
  tableCode,
  restaurantName,
  lang,
  menuItems,
  categories,
  onSelectItem,
  onSelectCategory,
}: MenuAiChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isMultiline, setIsMultiline] = useState(false);
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open && messages.length > 0) {
      const timer = window.setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: 'auto' });
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [open, messages.length]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, sending, open]);

  // Auto-resize textarea and switch UI smoothly between single-line pill and multi-line composer
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 132);
    el.style.height = `${Math.max(44, nextHeight)}px`;
    setIsMultiline(input.includes('\n') || el.scrollHeight > 48);
  }, [input]);

  const sendPrompt = async (text: string) => {
    const clean = text.trim();
    if (!clean || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setIsMultiline(false);
    setSending(true);

    const sessionSummary = extractSessionSummary(messages);

    try {
      const res = await apiRequest<{
        reply: string;
        suggestedItemIds?: string[];
        suggestedCategoryId?: string | null;
      }>('/api/public/ai-menu-chat', {
        method: 'POST',
        body: {
          slug,
          tableCode,
          message: clean,
          ...(sessionSummary ? { sessionSummary } : {}),
          history: messages.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        },
      });

      const suggestedItems = (res.suggestedItemIds ?? [])
        .map((id) => menuItems.find((m) => m.id === id))
        .filter((m): m is MenuItem => Boolean(m));
      const suggestedCategory = res.suggestedCategoryId
        ? categories.find((c) => c.id === res.suggestedCategoryId) ?? null
        : null;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          suggestedItems,
          suggestedCategory,
        },
      ]);
    } catch (err) {
      const msgText = err instanceof Error ? err.message : '';
      if (msgText.includes('404')) {
        const fallback = buildLocalFallbackReply(clean, restaurantName, menuItems, categories);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: fallback.reply,
            suggestedItems: fallback.suggestedItems,
            suggestedCategory: fallback.suggestedCategory,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: msgText || 'Could not reach the menu assistant right now.',
          },
        ]);
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendPrompt(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendPrompt(input);
    }
  };

  return (
    <IosSheet
      open={open}
      onClose={onClose}
      ariaLabel="AI Menu Assistant"
      maxWidthClass="sm:max-w-lg"
    >
      {/* Header */}
      <div className="px-5 py-3.5 border-b-[0.5px] border-[#E5E5EA] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-black text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-black truncate">
              Menu Assistant
            </h2>
            <p className="text-[12px] text-[#6B6B6B] truncate">
              Ask about ingredients, options, or recommendations
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setInput('');
                setIsMultiline(false);
                if (textareaRef.current) textareaRef.current.style.height = '44px';
              }}
              title="New chat"
              aria-label="Start new chat session"
              className="w-8 h-8 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 dark:bg-white/10 dark:hover:bg-white/20 flex items-center justify-center text-black dark:text-white cursor-pointer ios-press shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu assistant"
            className="w-8 h-8 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 dark:bg-white/10 dark:hover:bg-white/20 flex items-center justify-center text-black dark:text-white cursor-pointer ios-press shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ChatMessages Area */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-4 min-h-[300px] max-h-[58vh] bg-white">
        {messages.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="py-4 space-y-4"
          >
            <div className="text-center space-y-1">
              <div className="text-[15px] font-bold text-black">
                Explore {restaurantName}
              </div>
              <p className="text-[13px] text-[#6B6B6B] max-w-xs mx-auto">
                Ask me anything to navigate the menu, dietary options, or ingredients.
              </p>
            </div>
            {/* shadcn-chatbot-kit PromptSuggestions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PROMPT_SUGGESTIONS.map((prompt, idx) => (
                <motion.button
                  key={prompt}
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.04, duration: 0.2 }}
                  onClick={() => void sendPrompt(prompt)}
                  className="text-left p-3 rounded-[14px] border border-[#E5E5EA] dark:border-white/12 bg-[#FAFAFA] dark:bg-[#2C2C2E] hover:bg-[#F2F2F7] dark:hover:bg-[#3A3A3C] text-[13px] font-medium text-black dark:text-white transition-colors cursor-pointer ios-press"
                >
                  {prompt}
                </motion.button>
              ))}
            </div>
          </motion.div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((msg) => (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className={`flex flex-col gap-2 ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] px-4 py-2.5 rounded-[18px] text-[14px] leading-[1.45] whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                    msg.role === 'user'
                      ? 'bg-black text-white rounded-br-[6px]'
                      : 'bg-[#F2F2F7] text-black rounded-bl-[6px]'
                  }`}
                >
                  {msg.content}
                </div>

                {/* Clickable Dish Recommendations */}
                {msg.suggestedItems && msg.suggestedItems.length > 0 && (
                  <div className="w-full max-w-[92%] space-y-1.5">
                    {msg.suggestedItems.map((item, idx) => {
                      const title = pickLocalizedText(item.name, item.nameSi, lang);
                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.06 + idx * 0.05, duration: 0.2 }}
                          onClick={() => {
                            onClose();
                            onSelectItem(item);
                          }}
                          className="w-full p-2 rounded-[14px] border border-[#E5E5EA] dark:border-white/12 bg-white dark:bg-[#2C2C2E] hover:bg-[#F9F9FB] dark:hover:bg-[#3A3A3C] flex items-center gap-3 text-left transition-colors cursor-pointer ios-press"
                        >
                          <div className="w-11 h-11 rounded-[10px] bg-[#F2F2F7] overflow-hidden shrink-0">
                            <DishVisual
                              imageUrl={item.imageUrl}
                              visualKey={item.visualKey}
                              name={title}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-bold text-black truncate">
                              {title}
                            </div>
                            <div className="text-[12px] text-[#6B6B6B] tabular-nums">
                              {formatLkr(item.price)} · {item.prepMinutes} min
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#8E8E93] shrink-0" />
                        </motion.button>
                      );
                    })}
                  </div>
                )}

                {/* Clickable Category Jump Chip */}
                {msg.suggestedCategory && (
                  <motion.button
                    type="button"
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.1, duration: 0.18 }}
                    onClick={() => {
                      onSelectCategory(msg.suggestedCategory!.id);
                      onClose();
                    }}
                    className="px-3.5 py-1.5 rounded-full bg-[#007AFF]/12 text-[#007AFF] text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer ios-press"
                  >
                    <span>
                      Browse{' '}
                      {pickLocalizedText(
                        msg.suggestedCategory.name,
                        msg.suggestedCategory.nameSi,
                        lang,
                      )}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </motion.button>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        )}

        {/* Animated Typing Indicator */}
        <AnimatePresence>
          {sending && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ duration: 0.16 }}
              className="flex items-start"
            >
              <div className="px-4 py-3 rounded-[18px] rounded-bl-[6px] bg-[#F2F2F7] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce [animation-delay:-0.2s]" />
                <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce [animation-delay:-0.1s]" />
                <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce" />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div ref={endRef} />
      </div>

      {/* shadcn-chatbot-kit Auto-Expanding MessageInput (Pill by default -> Rounded-20px composer on multiline) */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t-[0.5px] border-[#E5E5EA] bg-white safe-bottom shrink-0"
      >
        <div
          className={`flex gap-2 bg-[#F2F2F7] transition-all duration-200 ${
            isMultiline
              ? 'items-end rounded-[20px] p-2 pl-3.5'
              : 'items-center rounded-full p-1 pl-4'
          }`}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about dishes, allergies, or budget..."
            aria-label="Ask AI menu assistant"
            className="flex-1 bg-transparent text-[16px] text-black placeholder:text-[#8E8E93] focus:outline-none resize-none leading-[1.4] py-2.5 max-h-[132px] overflow-y-auto"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="w-9 h-9 rounded-full bg-black hover:bg-black/85 disabled:bg-[#E5E5EA] text-white disabled:text-[#8E8E93] flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed ios-press m-0.5"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        </div>
      </form>
    </IosSheet>
  );
}
