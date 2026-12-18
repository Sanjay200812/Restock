/** Icons and colours used to make goods and stores easy to recognise at a glance. */

export const categoryLook: Record<string, { icon: string; tint: string }> = {
  staples: { icon: '🌾', tint: '#f3e3bf' },
  oils: { icon: '🫙', tint: '#fbeaa8' },
  spices: { icon: '🌶️', tint: '#f9d2c4' },
  snacks: { icon: '🍪', tint: '#f2dcc6' },
  beverages: { icon: '☕', tint: '#e6d6c8' },
  personal_care: { icon: '🧼', tint: '#d7ecf6' },
  cleaning: { icon: '🧽', tint: '#dcefe0' },
  packaging: { icon: '📦', tint: '#ecdcc4' },
  disposables: { icon: '🥤', tint: '#e2e7f6' },
  ingredients: { icon: '🧂', tint: '#eeeeea' },
  stationery: { icon: '🏷️', tint: '#efe2f3' },
  other: { icon: '🛒', tint: '#e5f2ea' },
};

export const lookFor = (category: string) => categoryLook[category] ?? categoryLook.other;

export const businessLook: Record<string, { icon: string; label: string; from: string; to: string }> = {
  grocery: { icon: '🛒', label: 'Kirana store', from: '#1f6f4a', to: '#3d9b6a' },
  bakery: { icon: '🥐', label: 'Bakery', from: '#9a5b1f', to: '#d18b3c' },
  cafe_restaurant: { icon: '☕', label: 'Cafe', from: '#6b4226', to: '#a4703f' },
  packaging_supplier: { icon: '📦', label: 'Packaging', from: '#7a5c2e', to: '#b38a4c' },
  catering: { icon: '🍲', label: 'Catering', from: '#a23e2a', to: '#d86d4b' },
  other: { icon: '🏪', label: 'Store', from: '#25536e', to: '#4a87a8' },
};

export const storeLook = (type?: string) => businessLook[type ?? 'other'] ?? businessLook.other;
