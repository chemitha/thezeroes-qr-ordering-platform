import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, ChevronRight, Sparkles, X } from 'lucide-react';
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

const PROMPT_SUGGESTIONS = [
  'What is vegetarian or vegan?',
  'Best drinks under LKR 1,000?',
  'What are your fastest dishes?',
  'Show me spicy Sri Lankan mains',
];

/**
 * shadcn-chatbot-kit inspired AI Menu Navigator with PromptSuggestions,
 * ChatMessages, typing indicator, and clickable dish/category navigation cards.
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
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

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
    setSending(true);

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
          history: nextHistory.slice(-6).map((m) => ({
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
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : 'Could not reach the menu assistant right now.',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendPrompt(input);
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
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu assistant"
          className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer ios-press shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* ChatMessages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 min-h-[300px] max-h-[58vh] bg-white">
        {messages.length === 0 ? (
          <div className="py-4 space-y-4">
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
              {PROMPT_SUGGESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendPrompt(prompt)}
                  className="text-left p-3 rounded-[14px] border border-[#E5E5EA] bg-[#FAFAFA] hover:bg-[#F2F2F7] text-[13px] font-medium text-black transition-colors cursor-pointer ios-press"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-2 ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[85%] px-4 py-2.5 rounded-[18px] text-[14px] leading-[1.45] ${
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
                  {msg.suggestedItems.map((item) => {
                    const title = pickLocalizedText(item.name, item.nameSi, lang);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectItem(item);
                        }}
                        className="w-full p-2 rounded-[14px] border border-[#E5E5EA] bg-white hover:bg-[#F9F9FB] flex items-center gap-3 text-left transition-colors cursor-pointer ios-press"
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
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Clickable Category Jump Chip */}
              {msg.suggestedCategory && (
                <button
                  type="button"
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
                </button>
              )}
            </div>
          ))
        )}

        {/* Typing Indicator */}
        {sending && (
          <div className="flex items-start">
            <div className="px-4 py-3 rounded-[18px] rounded-bl-[6px] bg-[#F2F2F7] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce [animation-delay:-0.2s]" />
              <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce [animation-delay:-0.1s]" />
              <span className="w-2 h-2 rounded-full bg-[#8E8E93] animate-bounce" />
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* shadcn-chatbot-kit MessageInput */}
      <form
        onSubmit={handleSubmit}
        className="p-3 border-t-[0.5px] border-[#E5E5EA] bg-white safe-bottom flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about dishes, allergies, or budget..."
          aria-label="Ask AI menu assistant"
          className="flex-1 h-11 px-4 rounded-full bg-[#F2F2F7] text-[16px] text-black placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="w-11 h-11 rounded-full bg-black hover:bg-black/85 disabled:bg-[#E5E5EA] text-white disabled:text-[#8E8E93] flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed ios-press"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      </form>
    </IosSheet>
  );
}
