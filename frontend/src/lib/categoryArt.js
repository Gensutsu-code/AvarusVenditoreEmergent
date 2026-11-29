import categoryArtwork from './categoryArtwork.json';

const BY_NAME = [
  [/фильтр/i, 'filters'], [/тормоз/i, 'brakes'], [/подвеск|амортиз|рессор/i, 'suspension'],
  [/охлажд|радиатор/i, 'cooling'], [/рул/i, 'steering'], [/двигат|мотор/i, 'engine'],
  [/свет|фар|ламп|электр/i, 'lighting'], [/трансмис|кпп|коробк|сцеплен/i, 'transmission'],
  [/пневм|воздух/i, 'pneumatics'], [/аксессуар/i, 'accessories'], [/инструмент/i, 'tools'],
  [/топлив/i, 'fuel-system'], [/ступиц|колес/i, 'wheel-hubs'], [/прицеп|полуприцеп/i, 'trailer-parts'],
  [/масл|жидкост|антифриз/i, 'fluids'], [/проч|друг|разн/i, 'other-parts'],
];

export function artworkFor(category) {
  const direct = categoryArtwork[category.id] || categoryArtwork[category.slug];
  if (direct) return direct;
  const hit = BY_NAME.find(([pattern]) => pattern.test(category.name || ''));
  return hit ? `/catalog-category-art/${hit[1]}.webp` : category.image_url;
}
