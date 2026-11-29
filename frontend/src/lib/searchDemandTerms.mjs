// Keep product terms and article numbers only. Never keep arbitrary free-form text.
export const OTHER_DEMAND = 'Прочие запросы';
const terms = new Set((
  'daf xf cf lf 95 105 106 85 65 75 85 95 ман man tgx tgs tga tgl tgm ' +
  'volvo вольво fh fh12 fh13 fh16 fm fmx renault рено premium magnum kerax ' +
  'iveco ивеко stralis daily eurocargo scania скания mercedes mercedes-benz actros atego axor ' +
  'камаз маз газ газель урал шмитц schmitz krone kogel тонар saf саф bpw wabco knorr bremse ' +
  'paccar паккар hengst mann filter mahle bosch febi sachs skf luk febest henger lemarforder lemforder ' +
  'фара фары стекло лампа лампы фонарь фонари птф туманка противотуманная противотуманный ' +
  'кольцо кольца металлическое металлический сальник манжета прокладка втулка ступица ступицы ' +
  'ступичный подшипник ось оси мост прицеп тягач полуприцеп прицепа колодка колодки диск диски ' +
  'тормозной тормозные тормоза суппорт суппорта трещотка трещетки накладки пневмобаллон ' +
  'фильтр фильтры масляный масляные воздушный воздушные топливный топливные салонный ' +
  'насос помпа форсунка форсунки топливная двигатель двигателя двс поршень цилиндр цилиндра вкладыш ' +
  'ремкомплект комплект ремень ролик натяжитель головка гбц турбина интеркулер радиатор термостат ' +
  'шланг патрубок трубка клапан компрессор осушитель датчик давления температуры абс abs ebs adblue ' +
  'сцепление сцепления выжимной корзина маховик кпп коробка кардан крестовина редуктор шестерня ' +
  'рессора рессоры амортизатор подушка подушки кабины кронштейн бампер решетка зеркало зеркала ' +
  'колесо колеса колёсный колесный гайка колпак шпилька болт пыльник втулки кабель штекер разъем ' +
  'стартер генератор акб щетка дворники щетки резинка масло антифриз смазка ' +
  'левый левая левое правый правая правое передний передняя переднее задний задняя заднее ' +
  'нижний верхний наружный внутренний ручной электрический оригинал аналог комплект универсальный ' +
  'масляного воздушного топливного масляная маслоотделитель гидравлический подвеска рулевой рулевая ' +
  'egr agr abs asr ebs ecas vgt pto led halogen xenon h1 h3 h4 h7 h11 r5w p21w w5w ' +
  'euro европа deutz cummins perkins cat caterpillar rvi detroit yuchai weichai shacman faw foton howo sitrak shaanxi ' +
  'sampa dt febest dayco timken ntn fag elring victor reinz valeo hella mahle knecht fleetguard hino isuzu zf lemforder ' +
  'тормоз тормозок ретардер интардер энергоаккумулятор энергач камера мембрана диафрагма модулятор регулятор ' +
  'кран ускорительный разгрузочный защитный обратный главный четырехконтурный тормозная пневматический ' +
  'балансир башмак сайлентблок рычаг стремянка шкворень барабан накладка седло палец полурессора амортизатор ' +
  'ступичный поворотный кулак цапфа фланец крыльчатка привод полуось шрус ведомый ведущий трапеция коромысло ' +
  'теплообменник бачок ресивер теплообменный гильза шатун блок коленвал распредвал распылитель тнвд термомуфта ' +
  'замок букса конус седельно сцепной фаркоп дышло опора опорный подъемный пневмоподвеска подъемник шторка ' +
  'шина покрышка седельный колесная грузовая зимняя рулевая ведущая прицепная резина вентиль обод колпачок ' +
  'оптика стеклофара рассеиватель отражатель лампочка указатель поворотник поворота габаритный габаритная ' +
  'противотуманное противотуманка ближний дальний света диодный светодиодный линза кассета разъём розетка жгут ' +
  'коленвала распредвала распредвал коленвал наддува кислорода коленчатый рулевого наконечник тяга сошка шкала ' +
  'реактивный штанга трос пневморессора пневмоподушка пневмокран пневмолиния тормозного узел плита крышка ' +
  'редукционный выпускной впускной электромагнитный реле электроклапан выпускного впускного двигателя ' +
  'без с регулировкой регулировки авторегулировкой авторегулировки кабина евро euro'
).toLowerCase().replace(/ё/g,'е').split(/\s+/));
const skip = new Set(['на','для','нужна','нужен','нужны','нужно','найти','ищу','пожалуйста','подберите','мне','артикул','арт.','номер','oem','oe']);
const vin = /(?:^|[^a-z0-9])[a-hj-npr-z0-9]{17}(?:$|[^a-z0-9])/i;
const contact = /[@:+()=\n\r]|(?:https?|наценк|доход|прибыл|кэшбэк|cashback|\bvin\b|телефон|адрес|паспорт|карт[аыу]|клиент|логин|партнер|снилс|\binn\b|инн)/i;
const phone = /(?:^|\D)(?:[78][\s.-]?)?9(?:[\s.-]?\d){9}(?:\D|$)/;
const snils = /(?:^|\D)\d{3}-\d{3}-\d{3}[\s-]?\d{2}(?:\D|$)/;
const plate = /^[авекмнорстухabekmhopctyx]\d{3}[авекмнорстухabekmhopctyx]{2}(?:\d{2,3})?$/i;

// Russian part names appear in nominative, genitive and plural forms in the same query.
const inflected = new Set(terms);
const nounEnds = ['а','у','ом','е','ы','и','ов','ам','ами','ах','ой','я','ю','ей','ях','ям','ями','ок'];
for (const term of terms) {
  if (!/^[а-я]{4,}$/.test(term)) continue;
  const adjective = term.match(/^(.+?)(?:ый|ий|ой|ая|яя|ое|ее|ые|ие)$/);
  if (adjective) {
    for (const end of ['ый','ий','ой','ая','яя','ое','ее','ые','ие','ого','его','ом','ем','ых','их','ым','им','ую','юю','ей','ыми','ими']) inflected.add(adjective[1] + end);
  } else {
    const stem = term.replace(/[аьяй]$/,'');
    for (const end of nounEnds) inflected.add(stem + end);
  }
}

function numericArticle(word) {
  if (!/^\d{3,13}$/.test(word)) return false;
  if (/^(?:[78][3489]\d{9}|9\d{9}|(?:495|499|812)\d{7}|1[2-9]\d{2}[2-9]\d{6})$/.test(word)) return false;
  if (word.length === 11) {
    const sum = Array.from(word.slice(0,9), (n,i)=>Number(n)*(9-i)).reduce((a,b)=>a+b,0);
    if ((sum % 101) % 100 === Number(word.slice(9))) return false;
  }
  if (word.length === 12) {
    const checksum = weights => weights.reduce((sum,v,i)=>sum+v*Number(word[i]),0)%11%10;
    if (checksum([7,2,4,10,3,5,9,4,6,8]) === +word[10] &&
        checksum([3,7,2,4,10,3,5,9,4,6,8]) === +word[11]) return false;
  }
  return true;
}

function article(word) {
  if (/^\d+$/.test(word)) return numericArticle(word);
  if (/^\d{2}\.\d{5}\.\d{4}$/.test(word) || /^\d\.\d{5}$/.test(word)) return true;
  if (/^\d{3}\/\d{2}(?:r\d{2}(?:\.5)?)?$|^r\d{2}(?:\.5)?$/.test(word)) return true;
  if (!/^(?=.{3,22}$)(?=.*\d)(?=.*[a-z])[a-z0-9]+(?:[-./][a-z0-9]+){0,3}$/.test(word)) return false;
  // Anonymous technical codes may contain letters. Exclude name-like prefixes and words with digits appended.
  return (word.match(/[a-z]+/g)||[]).every(part=>part.length<=3 || terms.has(part) || ['rlde','llde','rl','ll','kpd'].includes(part));
}

export function demandLabel(value) {
  if (typeof value !== 'string' || !value.trim() || value.length>150 || value===OTHER_DEMAND) return OTHER_DEMAND;
  const normalized=value.normalize('NFKC').trim().toLowerCase().replace(/ё/g,'е');
  if (vin.test(normalized)||contact.test(normalized)||phone.test(normalized)||snils.test(normalized)||/\d{14,}/.test(normalized)) return OTHER_DEMAND;
  if (/^\d{3}\/\d{2}\s+r\d{2}(?:\.5)?$/.test(normalized)) return normalized.replace(/\s+/g,'').toUpperCase();
  if (/^\d{3} \d{3} \d{3} \d$/.test(normalized)) {
    const compact=normalized.replace(/ /g,'');
    return numericArticle(compact)?compact:OTHER_DEMAND;
  }
  const words=normalized.split(/[,;\s]+/).filter(word=>word && !skip.has(word));
  if (!words.length || words.some(word=>plate.test(word))) return OTHER_DEMAND;
  if (words.length===1 && article(words[0]) && !inflected.has(words[0])) return words[0].toUpperCase();
  const hasPart = words.some(word=>inflected.has(word));
  if (!hasPart) return OTHER_DEMAND;
  const kept = words.filter(word=>inflected.has(word) || article(word) || /^\d{1,3}(?:мм|mm)?$/.test(word));
  return kept.slice(0,9).map(word=>inflected.has(word)?word:word.toUpperCase()).join(' ') || OTHER_DEMAND;
}
