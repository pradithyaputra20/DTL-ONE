import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  Baby,
  Banknote,
  BarChart3,
  Beef,
  Bell,
  Bike,
  BookOpen,
  Bookmark,
  Box,
  Briefcase,
  Building2,
  Bus,
  CakeSlice,
  Camera,
  CandlestickChart,
  Car,
  CircleDot,
  Coffee,
  Coins,
  Compass,
  CreditCard,
  Droplets,
  Dumbbell,
  Film,
  Flame,
  Flower2,
  FolderKanban,
  Fuel,
  Gamepad2,
  Gem,
  Gift,
  Globe,
  GraduationCap,
  Headphones,
  HeartPulse,
  HelpCircle,
  Hospital,
  Hotel,
  House,
  KeyRound,
  Landmark,
  Laptop,
  Layers,
  Library,
  Luggage,
  MapPin,
  Music,
  Package,
  ParkingCircle,
  PawPrint,
  Pencil,
  PiggyBank,
  Pill,
  Pizza,
  Plane,
  Presentation,
  Printer,
  Receipt,
  Salad,
  School,
  Scissors,
  ShieldPlus,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  ShoppingCart,
  Sofa,
  Stethoscope,
  Sun,
  Tag,
  Ticket,
  TrainFront,
  TramFront,
  TreePalm,
  TrendingUp,
  Tv,
  Utensils,
  Vault,
  Wallet,
  Watch,
  Wifi,
  Wine,
  Wrench,
  Zap,
} from 'lucide-react';

export const ICON_CATEGORIES = [
  'All',
  'Money & Banks',
  'Food & Dining',
  'Transport',
  'Shopping',
  'Home & Utilities',
  'Health',
  'Education',
  'Entertainment',
  'Business & Work',
  'Travel',
  'Lifestyle',
  'Savings & Investments',
  'Other',
] as const;

export type IconCategory = (typeof ICON_CATEGORIES)[number];
export type ConcreteIconCategory = Exclude<IconCategory, 'All'>;

export interface IconCatalogItem {
  id: string;
  label: string;
  category: ConcreteIconCategory;
  keywords: string[];
  component: LucideIcon;
}

export const ICON_CATALOG: IconCatalogItem[] = [
  // Money & Banks
  { id: 'landmark', label: 'Bank', category: 'Money & Banks', keywords: ['bank', 'money', 'institution', 'finance', 'bca', 'mandiri'], component: Landmark },
  { id: 'wallet', label: 'Wallet', category: 'Money & Banks', keywords: ['wallet', 'bank', 'money', 'cash', 'purse'], component: Wallet },
  { id: 'banknote', label: 'Cash', category: 'Money & Banks', keywords: ['cash', 'banknote', 'money', 'salary', 'income', 'bank'], component: Banknote },
  { id: 'credit-card', label: 'Credit Card', category: 'Money & Banks', keywords: ['credit', 'card', 'bank', 'debit', 'paylater', 'money'], component: CreditCard },
  { id: 'coins', label: 'Coins', category: 'Money & Banks', keywords: ['coins', 'money', 'change', 'bank', 'tip'], component: Coins },
  { id: 'receipt', label: 'Receipt', category: 'Money & Banks', keywords: ['receipt', 'bill', 'invoice', 'tax', 'money', 'bank'], component: Receipt },
  { id: 'arrow-left-right', label: 'Transfer', category: 'Money & Banks', keywords: ['transfer', 'swap', 'exchange', 'bank', 'money'], component: ArrowLeftRight },

  // Food & Dining
  { id: 'utensils', label: 'Restaurant', category: 'Food & Dining', keywords: ['food', 'restaurant', 'dining', 'meal', 'lunch', 'dinner', 'eat'], component: Utensils },
  { id: 'coffee', label: 'Coffee', category: 'Food & Dining', keywords: ['coffee', 'cafe', 'drink', 'food', 'breakfast', 'tea'], component: Coffee },
  { id: 'shopping-basket', label: 'Groceries', category: 'Food & Dining', keywords: ['groceries', 'food', 'market', 'supermarket', 'produce'], component: ShoppingBasket },
  { id: 'pizza', label: 'Pizza', category: 'Food & Dining', keywords: ['pizza', 'food', 'fast food', 'snack', 'delivery'], component: Pizza },
  { id: 'cake-slice', label: 'Bakery', category: 'Food & Dining', keywords: ['cake', 'bakery', 'dessert', 'food', 'sweet'], component: CakeSlice },
  { id: 'wine', label: 'Beverage', category: 'Food & Dining', keywords: ['wine', 'drink', 'bar', 'food', 'beverage'], component: Wine },
  { id: 'beef', label: 'Steak', category: 'Food & Dining', keywords: ['meat', 'beef', 'steak', 'food', 'protein', 'grill'], component: Beef },
  { id: 'salad', label: 'Healthy Food', category: 'Food & Dining', keywords: ['salad', 'food', 'healthy', 'vegan', 'meal'], component: Salad },

  // Transport
  { id: 'car', label: 'Car', category: 'Transport', keywords: ['car', 'transport', 'taxi', 'ride', 'drive', 'auto'], component: Car },
  { id: 'bus', label: 'Bus', category: 'Transport', keywords: ['bus', 'transport', 'transit', 'public', 'commute'], component: Bus },
  { id: 'train-front', label: 'Train', category: 'Transport', keywords: ['train', 'mrt', 'krl', 'transport', 'rail', 'commute'], component: TrainFront },
  { id: 'fuel', label: 'Fuel', category: 'Transport', keywords: ['fuel', 'gas', 'petrol', 'transport', 'car', 'station'], component: Fuel },
  { id: 'bike', label: 'Bike', category: 'Transport', keywords: ['bike', 'bicycle', 'transport', 'cycle', 'scooter'], component: Bike },
  { id: 'tram-front', label: 'Tram', category: 'Transport', keywords: ['tram', 'lrt', 'transport', 'rail', 'city'], component: TramFront },
  { id: 'parking-circle', label: 'Parking', category: 'Transport', keywords: ['parking', 'toll', 'transport', 'car'], component: ParkingCircle },

  // Shopping
  { id: 'shopping-cart', label: 'Shopping Cart', category: 'Shopping', keywords: ['shopping', 'cart', 'store', 'buy', 'ecommerce'], component: ShoppingCart },
  { id: 'shopping-bag', label: 'Shopping Bag', category: 'Shopping', keywords: ['shopping', 'bag', 'mall', 'retail', 'purchase'], component: ShoppingBag },
  { id: 'shirt', label: 'Clothes', category: 'Shopping', keywords: ['clothes', 'fashion', 'apparel', 'shopping', 'shirt'], component: Shirt },
  { id: 'gift', label: 'Gifts', category: 'Shopping', keywords: ['gift', 'present', 'shopping', 'birthday', 'donation'], component: Gift },
  { id: 'tag', label: 'Deals', category: 'Shopping', keywords: ['tag', 'price', 'discount', 'shopping', 'sale'], component: Tag },
  { id: 'package', label: 'Delivery', category: 'Shopping', keywords: ['package', 'parcel', 'shipping', 'shopping', 'box'], component: Package },
  { id: 'watch', label: 'Accessories', category: 'Shopping', keywords: ['watch', 'accessories', 'jewelry', 'shopping', 'gadget'], component: Watch },

  // Home & Utilities
  { id: 'house', label: 'House', category: 'Home & Utilities', keywords: ['house', 'home', 'rent', 'mortgage', 'housing', 'property'], component: House },
  { id: 'zap', label: 'Electricity', category: 'Home & Utilities', keywords: ['electricity', 'power', 'energy', 'home', 'utilities', 'pln'], component: Zap },
  { id: 'droplets', label: 'Water', category: 'Home & Utilities', keywords: ['water', 'home', 'utilities', 'pdam', 'bill'], component: Droplets },
  { id: 'wifi', label: 'Internet', category: 'Home & Utilities', keywords: ['wifi', 'internet', 'fiber', 'home', 'utilities', 'broadband'], component: Wifi },
  { id: 'flame', label: 'Gas Utility', category: 'Home & Utilities', keywords: ['gas', 'stove', 'heat', 'home', 'utilities'], component: Flame },
  { id: 'sofa', label: 'Furniture', category: 'Home & Utilities', keywords: ['sofa', 'furniture', 'decor', 'home', 'living'], component: Sofa },
  { id: 'wrench', label: 'Maintenance', category: 'Home & Utilities', keywords: ['wrench', 'repair', 'maintenance', 'home', 'tools'], component: Wrench },

  // Health
  { id: 'hospital', label: 'Hospital', category: 'Health', keywords: ['hospital', 'clinic', 'doctor', 'health', 'medical'], component: Hospital },
  { id: 'pill', label: 'Medicine', category: 'Health', keywords: ['medicine', 'pharmacy', 'drug', 'health', 'pill', 'vitamin'], component: Pill },
  { id: 'dumbbell', label: 'Fitness', category: 'Health', keywords: ['fitness', 'gym', 'workout', 'health', 'sport'], component: Dumbbell },
  { id: 'heart-pulse', label: 'Wellness', category: 'Health', keywords: ['wellness', 'heart', 'checkup', 'health', 'insurance'], component: HeartPulse },
  { id: 'stethoscope', label: 'Checkup', category: 'Health', keywords: ['stethoscope', 'doctor', 'consultation', 'health'], component: Stethoscope },
  { id: 'shield-plus', label: 'Insurance', category: 'Health', keywords: ['insurance', 'protection', 'health', 'shield'], component: ShieldPlus },

  // Education
  { id: 'graduation-cap', label: 'Graduation', category: 'Education', keywords: ['graduation', 'education', 'tuition', 'college', 'degree'], component: GraduationCap },
  { id: 'book-open', label: 'Books', category: 'Education', keywords: ['book', 'reading', 'study', 'education', 'course'], component: BookOpen },
  { id: 'pencil', label: 'Supplies', category: 'Education', keywords: ['pencil', 'stationery', 'school', 'education', 'write'], component: Pencil },
  { id: 'library', label: 'Library', category: 'Education', keywords: ['library', 'education', 'research', 'campus'], component: Library },
  { id: 'school', label: 'School', category: 'Education', keywords: ['school', 'class', 'education', 'academy'], component: School },

  // Entertainment
  { id: 'film', label: 'Movies', category: 'Entertainment', keywords: ['film', 'movie', 'cinema', 'entertainment', 'streaming'], component: Film },
  { id: 'gamepad-2', label: 'Gaming', category: 'Entertainment', keywords: ['game', 'gaming', 'console', 'entertainment', 'play'], component: Gamepad2 },
  { id: 'music', label: 'Music', category: 'Entertainment', keywords: ['music', 'concert', 'audio', 'entertainment', 'spotify'], component: Music },
  { id: 'tv', label: 'Television', category: 'Entertainment', keywords: ['tv', 'subscription', 'show', 'entertainment', 'media'], component: Tv },
  { id: 'ticket', label: 'Events', category: 'Entertainment', keywords: ['ticket', 'event', 'concert', 'show', 'entertainment'], component: Ticket },
  { id: 'headphones', label: 'Audio', category: 'Entertainment', keywords: ['headphones', 'podcast', 'music', 'entertainment'], component: Headphones },

  // Business & Work
  { id: 'briefcase', label: 'Work', category: 'Business & Work', keywords: ['work', 'business', 'job', 'office', 'freelance', 'salary'], component: Briefcase },
  { id: 'laptop', label: 'Equipment', category: 'Business & Work', keywords: ['laptop', 'computer', 'hardware', 'equipment', 'work', 'software'], component: Laptop },
  { id: 'building-2', label: 'Company', category: 'Business & Work', keywords: ['building', 'company', 'office', 'business', 'corporate'], component: Building2 },
  { id: 'printer', label: 'Printing', category: 'Business & Work', keywords: ['printer', 'office', 'supplies', 'work', 'business'], component: Printer },
  { id: 'presentation', label: 'Consulting', category: 'Business & Work', keywords: ['presentation', 'client', 'meeting', 'business', 'work'], component: Presentation },
  { id: 'folder-kanban', label: 'Projects', category: 'Business & Work', keywords: ['project', 'workflow', 'task', 'business', 'work'], component: FolderKanban },

  // Travel
  { id: 'plane', label: 'Flight', category: 'Travel', keywords: ['plane', 'flight', 'airline', 'travel', 'trip', 'airport'], component: Plane },
  { id: 'luggage', label: 'Luggage', category: 'Travel', keywords: ['luggage', 'suitcase', 'travel', 'vacation', 'bag'], component: Luggage },
  { id: 'map-pin', label: 'Destination', category: 'Travel', keywords: ['map', 'location', 'destination', 'travel', 'place'], component: MapPin },
  { id: 'compass', label: 'Explore', category: 'Travel', keywords: ['compass', 'adventure', 'tour', 'travel'], component: Compass },
  { id: 'hotel', label: 'Hotel', category: 'Travel', keywords: ['hotel', 'stay', 'resort', 'lodging', 'travel'], component: Hotel },
  { id: 'tree-palm', label: 'Holiday', category: 'Travel', keywords: ['holiday', 'beach', 'vacation', 'travel', 'island'], component: TreePalm },

  // Lifestyle
  { id: 'scissors', label: 'Personal Care', category: 'Lifestyle', keywords: ['scissors', 'haircut', 'salon', 'grooming', 'lifestyle'], component: Scissors },
  { id: 'paw-print', label: 'Pets', category: 'Lifestyle', keywords: ['pet', 'dog', 'cat', 'vet', 'lifestyle'], component: PawPrint },
  { id: 'baby', label: 'Family', category: 'Lifestyle', keywords: ['baby', 'kids', 'family', 'child', 'lifestyle'], component: Baby },
  { id: 'flower-2', label: 'Garden', category: 'Lifestyle', keywords: ['flower', 'garden', 'plant', 'lifestyle', 'spa'], component: Flower2 },
  { id: 'camera', label: 'Photography', category: 'Lifestyle', keywords: ['camera', 'photo', 'hobby', 'lifestyle'], component: Camera },
  { id: 'sun', label: 'Leisure', category: 'Lifestyle', keywords: ['sun', 'outdoor', 'weekend', 'lifestyle'], component: Sun },

  // Savings & Investments
  { id: 'piggy-bank', label: 'Savings', category: 'Savings & Investments', keywords: ['piggy', 'bank', 'savings', 'emergency', 'deposit', 'goal'], component: PiggyBank },
  { id: 'trending-up', label: 'Investments', category: 'Savings & Investments', keywords: ['investment', 'growth', 'stocks', 'roi', 'profit'], component: TrendingUp },
  { id: 'candlestick-chart', label: 'Stocks', category: 'Savings & Investments', keywords: ['stocks', 'trading', 'market', 'crypto', 'investment'], component: CandlestickChart },
  { id: 'gem', label: 'Gold & Assets', category: 'Savings & Investments', keywords: ['gold', 'gem', 'jewelry', 'asset', 'investment'], component: Gem },
  { id: 'vault', label: 'Vault', category: 'Savings & Investments', keywords: ['vault', 'reserve', 'savings', 'deposit', 'safe'], component: Vault },
  { id: 'bar-chart-3', label: 'Dividends', category: 'Savings & Investments', keywords: ['chart', 'dividend', 'yield', 'bond', 'investment'], component: BarChart3 },

  // Other
  { id: 'circle-dot', label: 'General', category: 'Other', keywords: ['general', 'other', 'misc', 'default'], component: CircleDot },
  { id: 'layers', label: 'Bundle', category: 'Other', keywords: ['layers', 'bundle', 'group', 'other'], component: Layers },
  { id: 'box', label: 'Miscellaneous', category: 'Other', keywords: ['box', 'misc', 'item', 'other'], component: Box },
  { id: 'bookmark', label: 'Saved', category: 'Other', keywords: ['bookmark', 'note', 'saved', 'other'], component: Bookmark },
  { id: 'bell', label: 'Reminder', category: 'Other', keywords: ['bell', 'reminder', 'alert', 'other'], component: Bell },
  { id: 'help-circle', label: 'Uncategorized', category: 'Other', keywords: ['help', 'unknown', 'uncategorized', 'other'], component: HelpCircle },
  { id: 'globe', label: 'Online', category: 'Other', keywords: ['globe', 'web', 'international', 'other'], component: Globe },
  { id: 'key-round', label: 'Access', category: 'Other', keywords: ['key', 'access', 'membership', 'other'], component: KeyRound },
];

const ICON_MAP = new Map<string, IconCatalogItem>(
  ICON_CATALOG.map((item) => [item.id, item])
);

export function getLucideIconById(id: string | null | undefined): IconCatalogItem | undefined {
  if (!id) return undefined;
  return ICON_MAP.get(id.trim());
}

export function filterIconCatalog(query: string, category: IconCategory): IconCatalogItem[] {
  const normalized = query.trim().toLowerCase();
  return ICON_CATALOG.filter((item) => {
    if (category !== 'All' && item.category !== category) {
      return false;
    }
    if (!normalized) return true;
    return (
      item.id.toLowerCase().includes(normalized) ||
      item.label.toLowerCase().includes(normalized) ||
      item.category.toLowerCase().includes(normalized) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(normalized))
    );
  });
}
