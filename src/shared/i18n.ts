import type { Language, OrderStatus } from './types.js';

export const GUEST_COPY: Record<
  Language,
  {
    tableLabel: string;
    roomLabel: string;
    openStatus: string;
    closedStatus: string;
    closedBanner: string;
    allCategories: string;
    soldOut: string;
    add: string;
    addToOrder: string;
    specialInstructions: string;
    specialInstructionsPlaceholder: string;
    orderNotes: string;
    orderNotesPlaceholder: string;
    yourCart: string;
    yourRoomCart: string;
    emptyCart: string;
    subtotal: string;
    placeOrder: string;
    placingOrder: string;
    callWaiter: string;
    callAttendant: string;
    requestBill: string;
    requestRoomBill: string;
    waiterCalled: string;
    attendantCalled: string;
    billRequested: string;
    roomBillRequested: string;
    liveOrders: string;
    liveRoomOrders: string;
    noOrdersYet: string;
    noRoomOrdersYet: string;
    orderPrefix: string;
    browseMenu: string;
    viewOrder: string;
    itemsCount: string;
    requiredOption: string;
    optionalOption: string;
    prepTime: string;
    tamilLaterNote: string;
    statuses: Record<OrderStatus, string>;
    statusDescriptions: Record<OrderStatus, string>;
    roomServedDescription: string;
    diningZoneLabel: string;
    diningZoneHint: string;
    roomZoneLabel: string;
    roomZoneHint: string;
  }
> = {
  en: {
    tableLabel: 'Table',
    roomLabel: 'Room',
    openStatus: 'Open Now',
    closedStatus: 'Currently Closed',
    closedBanner: 'This hotel & restaurant is not accepting new orders right now.',
    allCategories: 'All Items',
    soldOut: 'Sold Out',
    add: 'Add',
    addToOrder: 'Add to Order',
    specialInstructions: 'Special instructions',
    specialInstructionsPlaceholder: 'Less sugar, extra spicy, no onions...',
    orderNotes: 'Kitchen & delivery note',
    orderNotesPlaceholder: 'Allergies, extra cutlery, leave tray at door...',
    yourCart: 'Your Table Order',
    yourRoomCart: 'Your Room Service Order',
    emptyCart: 'Your cart is empty. Tap any item to customize and add.',
    subtotal: 'Order Total',
    placeOrder: 'Send Order to Kitchen',
    placingOrder: 'Sending...',
    callWaiter: 'Call Waiter',
    callAttendant: 'Call Attendant',
    requestBill: 'Request Bill',
    requestRoomBill: 'Request Room Bill',
    waiterCalled: 'Waiter notified for your table',
    attendantCalled: 'Attendant notified for your room',
    billRequested: 'Bill request sent to staff',
    roomBillRequested: 'Room folio bill requested',
    liveOrders: 'Live Table Orders',
    liveRoomOrders: 'Live Room Orders',
    noOrdersYet: 'No active orders for this table yet.',
    noRoomOrdersYet: 'No active room service orders for this room yet.',
    orderPrefix: 'Order',
    browseMenu: 'Menu',
    viewOrder: 'View Order',
    itemsCount: 'items',
    requiredOption: 'Required',
    optionalOption: 'Optional',
    prepTime: 'min',
    tamilLaterNote: 'EN · සිංහල',
    statuses: {
      received: 'Received',
      preparing: 'Preparing',
      ready: 'Ready',
      served: 'Served',
      cancelled: 'Cancelled',
    },
    statusDescriptions: {
      received: 'Sent straight to kitchen queue',
      preparing: 'Kitchen is preparing your dishes',
      ready: 'Ready for pickup by staff runner',
      served: 'Delivered to your table',
      cancelled: 'Order cancelled',
    },
    roomServedDescription: 'Delivered to your room',
    diningZoneLabel: 'Restaurant Dining Floor',
    diningZoneHint: 'Served directly to your dining table',
    roomZoneLabel: 'Hotel In-Room Service',
    roomZoneHint: 'Prepared for room tray delivery',
  },
  si: {
    tableLabel: 'මේසය',
    roomLabel: 'කාමරය',
    openStatus: 'විවෘතයි',
    closedStatus: 'දැනට වසා ඇත',
    closedBanner: 'මෙම හෝටලය සහ ආපනශාලාව දැනට නව ඇණවුම් භාර නොගනී.',
    allCategories: 'සියලුම කෑම',
    soldOut: 'අවසන්',
    add: 'එක් කරන්න',
    addToOrder: 'ඇණවුමට එක් කරන්න',
    specialInstructions: 'විශේෂ උපදෙස්',
    specialInstructionsPlaceholder: 'සීනි අඩුවෙන්, මිරිස් වැඩියෙන්...',
    orderNotes: 'මුළුතැන්ගෙයට සහ සේවාවට සටහනක්',
    orderNotesPlaceholder: 'ආහාර අසාත්මිකතා හෝ විශේෂ ඉල්ලීම්...',
    yourCart: 'ඔබේ මේසයේ ඇණවුම',
    yourRoomCart: 'ඔබේ කාමර සේවා ඇණවුම',
    emptyCart: 'ඇණවුම් ලැයිස්තුව හිස්ය. ආහාර තෝරා එක් කරන්න.',
    subtotal: 'මුළු එකතුව',
    placeOrder: 'මුළුතැන්ගෙයට යවන්න',
    placingOrder: 'යවමින් පවතී...',
    callWaiter: 'වේටර් කැඳවන්න',
    callAttendant: 'සේවකයෙකු කැඳවන්න',
    requestBill: 'බිල්පත ඉල්ලන්න',
    requestRoomBill: 'කාමර බිල්පත ඉල්ලන්න',
    waiterCalled: 'ඔබේ මේසයට වේටර් දැනුවත් කළා',
    attendantCalled: 'ඔබේ කාමරයට සේවකයෙකු දැනුවත් කළා',
    billRequested: 'බිල්පත් ඉල්ලීම කාර්ය මණ්ඩලයට යැව්වා',
    roomBillRequested: 'කාමර බිල්පත් ඉල්ලීම යැව්වා',
    liveOrders: 'සජීවී මේස ඇණවුම්',
    liveRoomOrders: 'සජීවී කාමර ඇණවුම්',
    noOrdersYet: 'මෙම මේසය සඳහා තවම ඇණවුම් නැත.',
    noRoomOrdersYet: 'මෙම කාමරය සඳහා තවම ඇණවුම් නැත.',
    orderPrefix: 'ඇණවුම',
    browseMenu: 'මෙනුව',
    viewOrder: 'ඇණවුම බලන්න',
    itemsCount: 'අයිතම',
    requiredOption: 'අත්‍යවශ්‍යයි',
    optionalOption: 'විකල්ප',
    prepTime: 'මිනි.',
    tamilLaterNote: 'EN · සිංහල',
    statuses: {
      received: 'ලැබුණි',
      preparing: 'සකසමින්',
      ready: 'සූදානම්',
      served: 'පිළිගන්වා ඇත',
      cancelled: 'අවලංගුයි',
    },
    statusDescriptions: {
      received: 'ඇණවුම මුළුතැන්ගෙයට ලැබී ඇත',
      preparing: 'ඔබේ ආහාර දැන් සකසමින් පවතී',
      ready: 'බෙදාහැරීමට සූදානම්ය',
      served: 'මේසයට පිළිගන්වා ඇත',
      cancelled: 'ඇණවුම අවලංගු කරන ලදී',
    },
    roomServedDescription: 'කාමරයට ලබා දෙන ලදී',
    diningZoneLabel: 'භෝජනාගාර මේස සේවාව',
    diningZoneHint: 'ඔබේ මේසයටම පිළිගන්වනු ලැබේ',
    roomZoneLabel: 'හෝටල් කාමර සේවාව',
    roomZoneHint: 'කාමරයටම ආහාර ගෙනැවිත් දෙනු ලැබේ',
  },
};

