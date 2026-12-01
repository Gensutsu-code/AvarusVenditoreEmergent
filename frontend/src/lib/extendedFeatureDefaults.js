export const extendedFeatureDefaults = {
  catalog_ui: { show_popular: true, show_new: true, show_discounts: true, search_min_chars: 2, search_limit: 8 },
  price_requests: {
    photo_mode: 'optional',
    instructions: 'Если вы нашли товар дешевле чем у нас, просто пришлите нам скриншот или накладную с артикулом и ценой товара. Мы рассмотрим ваш случай и сделаем для вас индивидуальную цену.',
  },
  cart_discounts: { max_requested_percent: 90, min_cart_total: 100000 },
  ai_assistant: {
    example_queries: 'Нужен топливный фильтр на DAF XF 105\nЧто есть из датчиков давления BOSCH?\nПодберите масляный фильтр, машина MAN TGA',
    show_handoff: true,
    show_add_to_cart: true,
  },
  admin_carts: { editing_enabled: true },
};
