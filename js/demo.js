(() => {
'use strict';

// Sample schedules for demo mode: used where the live feed cannot be reached
// (inside Claude's artifact viewer, or with ?demo). Every day is generated from
// per-channel templates, so the guide looks plausible but is not the real programme.

const S = 'Spielfilm', SE = 'Serie', SP = 'Sport', SH = 'Show', IN = 'Information', KI = 'Kinder';
const CODE = { [S]: 100, [SE]: 200, [SP]: 300, [SH]: 400, [IN]: 500, [KI]: 600 };

// [title, cat, genre, minutes, description, subtitles?]
const NEWS = (t, m, d = 'Aktuelle Nachrichten aus Deutschland und der Welt.') => [t, IN, 'Nachrichten', m, d];

const FAMILIES = {
  ard: {
    anchors: [['09:00', NEWS('Tagesschau', 5)], ['12:00', NEWS('Tagesschau', 10)], ['17:00', NEWS('Tagesschau', 15)],
      ['20:00', NEWS('Tagesschau', 15)], ['21:45', NEWS('Tagesthemen', 30, 'Hintergründe, Kommentare und das Wetter zum Tag.')]],
    pool: [
      ['ARD-Morgenmagazin', IN, 'Magazin', 90, 'Nachrichten, Service und Gespräche zum Start in den Tag.'],
      ['Sturm der Liebe', SE, 'Telenovela', 50, 'Im Fürstenhof überschlagen sich Liebe, Intrigen und Geschäfte.', ['Folge 4512', 'Folge 4513', 'Folge 4514']],
      ['Rote Rosen', SE, 'Telenovela', 50, 'Neue Gesichter und alte Geheimnisse im Hotel Drei Könige.', ['Folge 4021', 'Folge 4022']],
      ['Wer weiß denn sowas?', SH, 'Quiz', 50, 'Zwei Teams raten um die Wette, Wissen allein hilft selten weiter.'],
      ['Brisant', IN, 'Boulevard', 45, 'Boulevardmagazin mit Geschichten aus Deutschland.'],
      ['Verrückt nach Meer', IN, 'Reise', 50, 'Das Kreuzfahrtschiff steuert neue Häfen an.'],
      ['Hubert ohne Staller', SE, 'Krimi', 50, 'Ein Mord im Wolfratshauser Land beschäftigt das Revier.', ['Der Tote im Weiher', 'Falsches Spiel']],
      ['Live nach Neun', IN, 'Magazin', 50, 'Alltagsthemen, Service und Gäste im Studio.']
    ],
    prime: [
      ['Tatort', S, 'Krimi', 90, 'Ein Fall führt die Kommissare tief in ein Geflecht aus Schuld und Schweigen.', ['Der stille Gast', 'Nachtfrost', 'Am Ende des Flusses'], 0],
      ['Der größte Wunsch', S, 'Komödie', 90, 'Eine Familie muss kurz vor Weihnachten zusammenfinden.'],
      ['Polizeiruf 110', S, 'Krimi', 90, 'Ein verschwundenes Mädchen stellt das Ermittlerteam vor ein Rätsel.', ['Die Spur im Schnee']],
      ['Sportschau', SP, 'Fußball', 90, 'Berichte und Analysen vom Spieltag.']
    ]
  },
  zdf: {
    anchors: [['12:00', NEWS('heute', 10)], ['19:00', NEWS('heute', 20)], ['21:45', NEWS('heute journal', 30, 'Ausführliche Berichte und Interviews zu den Themen des Tages.')]],
    pool: [
      ['Volle Kanne', IN, 'Magazin', 90, 'Servicemagazin mit Tipps für den Alltag.'],
      ['Die Rosenheim-Cops', SE, 'Krimi', 50, 'Hofer und Stadler ermitteln in einem Todesfall auf einem Bauernhof.', ['Tod im Heustadl', 'Ein mörderischer Ausflug']],
      ['SOKO Wismar', SE, 'Krimi', 45, 'Die Ermittler finden eine Leiche am Hafen.', ['Ebbe und Flut']],
      ['Bares für Rares', SH, 'Antiquitäten', 50, 'Händler bieten auf Schätze vom Dachboden.'],
      ['Die Küchenschlacht', SH, 'Kochen', 45, 'Hobbyköche treten gegeneinander an.'],
      ['hallo deutschland', IN, 'Boulevard', 30, 'Geschichten und Menschen aus dem ganzen Land.'],
      ['drehscheibe', IN, 'Magazin', 50, 'Reportagen aus Deutschlands Regionen.']
    ],
    prime: [
      ['Der Bergdoktor', SE, 'Arztserie', 90, 'Martin Gruber kämpft um eine Patientin mit rätselhaften Symptomen.', ['Zwischen den Welten']],
      ['Ein starkes Team', S, 'Krimi', 90, 'Ein Anschlag auf einen Bauunternehmer führt das Team in die Berliner Immobilienszene.'],
      ['Der Alte', SE, 'Krimi', 60, 'Richter und sein Team ermitteln im Münchner Umland.'],
      ['Aktenzeichen XY ... ungelöst', IN, 'Kriminalität', 90, 'Ermittler bitten die Zuschauer um Hinweise.']
    ]
  },
  third: {
    anchors: [['20:00', NEWS('Tagesschau', 15)]],
    pool: [
      ['Panda, Gorilla & Co.', IN, 'Tiere', 50, 'Neues aus dem Zoo.'],
      ['Gefragt – Gejagt', SH, 'Quiz', 50, 'Kandidaten treten gegen den Jäger an.'],
      ['Rote Rosen', SE, 'Telenovela', 50, 'Neue Gesichter und alte Geheimnisse im Hotel Drei Könige.'],
      ['Die Ernährungs-Docs', IN, 'Gesundheit', 45, 'Ärzte zeigen, wie Essen bei Beschwerden helfen kann.'],
      ['Markt', IN, 'Verbraucher', 45, 'Verbrauchermagazin mit Tests und Recherchen.'],
      ['Expeditionen ins Tierreich', IN, 'Natur', 45, 'Naturdokumentation aus heimischen Wäldern.']
    ],
    prime: [
      ['Tatort', S, 'Krimi', 90, 'Wiederholung eines Falls aus der Krimireihe.', ['Spiel ohne Grenzen']],
      ['Die Ernährungs-Docs', IN, 'Gesundheit', 45, 'Ärzte zeigen, wie Essen bei Beschwerden helfen kann.'],
      ['Unsere Geschichte', IN, 'Geschichte', 45, 'Wie sich die Region in den letzten Jahrzehnten verändert hat.']
    ]
  },
  rtl: {
    anchors: [['12:00', NEWS('Punkt 12', 120, 'Das RTL-Mittagsjournal.')], ['18:45', NEWS('RTL Aktuell', 20)],
      ['19:05', ['Alles was zählt', SE, 'Soap', 35, 'Im Steinkamp-Imperium gerät einiges ins Wanken.']],
      ['19:40', ['Gute Zeiten, schlechte Zeiten', SE, 'Soap', 35, 'Im Kiez spitzt sich ein Streit zu.']]],
    pool: [
      ['Barbara Salesch – Das Strafgericht', SH, 'Gerichtsshow', 60, 'Fälle aus dem Gerichtssaal.'],
      ['Der Blaulicht-Report', SH, 'Doku-Soap', 60, 'Einsätze von Polizei und Rettungsdienst.'],
      ['Die Superhändler', SH, 'Doku-Soap', 60, 'Profis feilschen um Raritäten.'],
      ['Explosiv – Das Magazin', IN, 'Boulevard', 30, 'Boulevardmagazin.'],
      ['Exclusiv – Das Star-Magazin', IN, 'Boulevard', 15, 'Neues aus der Welt der Stars.']
    ],
    prime: [
      ['Wer wird Millionär?', SH, 'Quiz', 120, 'Günther Jauch fragt nach der Million.'],
      ['Let’s Dance', SH, 'Tanz', 180, 'Prominente tanzen um den Titel.'],
      ['Bauer sucht Frau', SH, 'Doku-Soap', 75, 'Landwirte suchen die große Liebe.']
    ]
  },
  sat1: {
    anchors: [['19:55', NEWS('SAT.1 Nachrichten', 20)]],
    pool: [
      ['SAT.1-Frühstücksfernsehen', IN, 'Magazin', 180, 'Wach werden mit Nachrichten und Unterhaltung.'],
      ['Auf Streife', SH, 'Doku-Soap', 60, 'Polizisten im Einsatz.'],
      ['Lebensretter hautnah', SH, 'Doku-Soap', 60, 'Notärzte und Sanitäter im Einsatz.'],
      ['Die Ruhrpottwache', SH, 'Doku-Soap', 60, 'Einsätze im Ruhrgebiet.'],
      ['Buchstaben Battle', SH, 'Quiz', 60, 'Prominente rätseln um Wörter.']
    ],
    prime: [
      ['The Voice of Germany', SH, 'Musik', 150, 'Die Coaches suchen neue Stimmen.'],
      ['Der lange Winter', S, 'Drama', 110, 'Ein Dorf in den Alpen wird eingeschneit, alte Konflikte brechen auf.', null, 2024, 'DE']
    ]
  },
  pro7: {
    anchors: [['17:00', ['taff', IN, 'Magazin', 60, 'Boulevard, Trends und Reportagen.']], ['18:00', NEWS('ProSieben :newstime', 10)],
      ['19:05', ['Galileo', SH, 'Wissen', 70, 'Das Wissensmagazin geht Alltagsphänomenen auf den Grund.']]],
    pool: [
      ['The Big Bang Theory', SE, 'Sitcom', 25, 'Sheldon stellt die Freundschaft der Clique auf die Probe.', ['Die Zeitzonen-Klausel', 'Das Babynamen-Theater']],
      ['Young Sheldon', SE, 'Sitcom', 25, 'Sheldon wächst in Texas auf.', ['Herzrasen und Gewissensbisse']],
      ['Two and a Half Men', SE, 'Sitcom', 25, 'Charlie und Alan geraten aneinander.', ['Ist das meine Hose?']],
      ['How I Met Your Mother', SE, 'Sitcom', 25, 'Ted erzählt, wie alles begann.', ['Platonisch']],
      ['Die Simpsons', SE, 'Animation', 25, 'Homer bringt Springfield durcheinander.', ['Marge und der Frauen-Club']],
      ['The Middle', SE, 'Sitcom', 25, 'Familie Heck kämpft mit dem Alltag.', ['Die Kartoffel']]
    ],
    prime: [
      ['Schatten über Berlin', S, 'Action', 120, 'Eine Ermittlerin jagt einen Hacker durch die Hauptstadt.', null, 2023, 'DE'],
      ['Joko & Klaas gegen ProSieben', SH, 'Spielshow', 180, 'Die beiden kämpfen um 15 Minuten Sendezeit.'],
      ['Grenzenlos', S, 'Abenteuer', 125, 'Zwei Brüder durchqueren die Wüste.', null, 2022, 'US']
    ]
  },
  vox: {
    anchors: [['19:00', ['Das perfekte Dinner', SH, 'Kochen', 60, 'Fünf Hobbyköche laden einander ein.', ['Tag 5: Lisa, Köln']]], ['20:00', ['Prominent!', IN, 'Boulevard', 15, 'Neues von den Stars.']]],
    pool: [
      ['Shopping Queen', SH, 'Mode', 60, 'Kandidatinnen shoppen ein Outfit zum Motto.'],
      ['Zwischen Tüll und Tränen', SH, 'Doku-Soap', 60, 'Bräute suchen ihr Kleid.'],
      ['Hot oder Schrott', SH, 'Test', 60, 'Tester prüfen kuriose Produkte.'],
      ['CSI: Miami', SE, 'Krimi', 55, 'Horatio Caine ermittelt.', ['Tödliche Wellen']],
      ['First Dates', SH, 'Dating', 60, 'Singles treffen sich zum Blind Date.']
    ],
    prime: [
      ['Die Höhle der Löwen', SH, 'Wirtschaft', 120, 'Gründer präsentieren ihre Ideen.'],
      ['Club der roten Bänder', SE, 'Drama', 90, 'Jugendliche halten im Krankenhaus zusammen.']
    ]
  },
  kabel1: {
    anchors: [['18:55', ['Achtung Kontrolle!', SH, 'Doku-Soap', 65, 'Kontrolleure im Einsatz.']]],
    pool: [
      ['Mein Lokal, Dein Lokal', SH, 'Kochen', 60, 'Wirte testen gegenseitig ihre Restaurants.'],
      ['Navy CIS', SE, 'Krimi', 50, 'Gibbs und sein Team ermitteln.', ['Gefährliche Fracht']],
      ['The Mentalist', SE, 'Krimi', 50, 'Patrick Jane liest Menschen wie Bücher.'],
      ['Abenteuer Leben', IN, 'Wissen', 60, 'Reportagen aus dem Alltag.'],
      ['Castle', SE, 'Krimi', 50, 'Ein Krimiautor hilft der Polizei.']
    ],
    prime: [
      ['Die glorreichen Sieben', S, 'Western', 135, 'Sieben Revolverhelden verteidigen ein Dorf.', null, 1960, 'US'],
      ['Der Clou', S, 'Gaunerkomödie', 130, 'Zwei Trickbetrüger planen den großen Coup.', null, 1973, 'US']
    ]
  },
  rtl2: {
    anchors: [['17:05', ['Berlin – Tag & Nacht', SE, 'Doku-Soap', 60, 'Die WG in Berlin hat neue Probleme.']], ['18:05', ['Köln 50667', SE, 'Doku-Soap', 60, 'Liebe und Streit in Köln.']]],
    pool: [
      ['Hartz und herzlich', SH, 'Doku-Soap', 120, 'Menschen aus Benjamin-Franklin-Village erzählen.'],
      ['Family Stories', SH, 'Doku-Soap', 60, 'Familien in schwierigen Lagen.'],
      ['Die Geissens', SH, 'Doku-Soap', 60, 'Eine schrecklich glamouröse Familie.'],
      ['Krass Schule', SE, 'Doku-Soap', 60, 'Alltag an einer Schule.']
    ],
    prime: [['Die Wollnys', SH, 'Doku-Soap', 120, 'Die Großfamilie plant einen Umzug.'], ['Nachtzug nach Lissabon', S, 'Thriller', 110, 'Ein Lehrer folgt einer Spur nach Portugal.', null, 2013, 'DE']]
  },
  kids: {
    pool: [
      ['Die Sendung mit der Maus', KI, 'Wissen', 30, 'Lach- und Sachgeschichten.'],
      ['Peppa Wutz', KI, 'Animation', 10, 'Peppa springt in Matschpfützen.'],
      ['Feuerwehrmann Sam', KI, 'Animation', 15, 'Sam rettet Pontypandy.'],
      ['Pumuckl', KI, 'Familie', 25, 'Der Kobold treibt Unfug in der Werkstatt.'],
      ['logo!', KI, 'Nachrichten', 10, 'Nachrichten für Kinder.'],
      ['Barbapapa', KI, 'Animation', 15, 'Die Barbapapas verwandeln sich.'],
      ['Paw Patrol', KI, 'Animation', 25, 'Die Hunde retten die Abenteuerbucht.']
    ],
    prime: [['Pippi Langstrumpf', S, 'Kinderfilm', 95, 'Pippi zieht in die Villa Kunterbunt.', null, 1969, 'SE']]
  },
  news: {
    hourly: NEWS('Nachrichten', 10),
    pool: [
      ['Mega-Bauwerke', IN, 'Technik', 50, 'Wie gigantische Bauprojekte entstehen.'],
      ['Wissen kompakt', IN, 'Wissen', 20, 'Ein Thema, kurz erklärt.'],
      ['Abenteuer Wildnis', IN, 'Natur', 50, 'Unterwegs in den letzten Wildnissen der Erde.'],
      ['Die Börse am Abend', IN, 'Wirtschaft', 20, 'Märkte und Kurse des Tages.'],
      ['Reportage', IN, 'Reportage', 50, 'Hintergründe zu einem Thema der Woche.']
    ],
    prime: [['Der Talk', IN, 'Gespräch', 50, 'Gäste aus Politik und Gesellschaft diskutieren.']]
  },
  culture: {
    anchors: [['19:20', ['Kulturzeit', IN, 'Kultur', 40, 'Das Kulturmagazin.']]],
    pool: [
      ['nano', IN, 'Wissenschaft', 30, 'Neues aus Forschung und Technik.'],
      ['Länder – Menschen – Abenteuer', IN, 'Reise', 45, 'Reise durch ferne Regionen.'],
      ['makro', IN, 'Wirtschaft', 30, 'Wirtschaft im Zusammenhang.'],
      ['Kabarett', SH, 'Comedy', 45, 'Kabarett und Satire.']
    ],
    prime: [['Wilder Norden', IN, 'Natur', 90, 'Natur zwischen Nordsee und Ostsee.'], ['Ein Sommer in Rom', S, 'Drama', 100, 'Eine Malerin sucht in Rom einen Neuanfang.', null, 2021, 'IT']]
  },
  neo: {
    pool: [
      ['Die Bergretter', SE, 'Drama', 90, 'Einsatz am Dachstein.'],
      ['Inspector Barnaby', SE, 'Krimi', 90, 'Ein Mord im beschaulichen Midsomer.', ['Tod im Pfarrhaus']],
      ['Bettys Diagnose', SE, 'Arztserie', 45, 'Betty kümmert sich um Patienten und Kollegen.'],
      ['Der Kriminalist', SE, 'Krimi', 60, 'Bruno Schumann ermittelt in Berlin.']
    ],
    prime: [['Wilsberg', S, 'Krimi', 90, 'Der Münsteraner Antiquar stolpert in einen Fall.']]
  },
  tele5: {
    pool: [
      ['Star Trek: Raumschiff Voyager', SE, 'Science-Fiction', 55, 'Die Voyager sucht den Weg nach Hause.'],
      ['Stargate', SE, 'Science-Fiction', 55, 'Das Team reist durch das Sternentor.'],
      ['Ghost Whisperer', SE, 'Mystery', 50, 'Melinda spricht mit Geistern.']
    ],
    prime: [['Die Rückkehr der Riesenkrake', S, 'Science-Fiction', 95, 'Ein Trashfilm mit viel Tinte.', null, 2009, 'US']]
  },
  sport: {
    pool: [
      ['Fußball: Bundesliga', SP, 'Fußball', 120, 'Live vom Spieltag.'],
      ['Handball: EHF Champions League', SP, 'Handball', 120, 'Topspiel der Woche.'],
      ['Tennis: ATP Tour', SP, 'Tennis', 150, 'Live aus der Halle.'],
      ['Sky Sport News', SP, 'Nachrichten', 60, 'Neues aus der Sportwelt.']
    ],
    prime: [['Fußball: Bundesliga', SP, 'Fußball', 120, 'Das Topspiel des Spieltags.']]
  }
};

const REGIONAL = {
  'BR Fernsehen Süd': 'Rundschau',
  'hr-fernsehen': 'hessenschau',
  'MDR-Fernsehen Sachsen': 'MDR aktuell',
  'NDR Fernsehen Niedersachsen': 'Hallo Niedersachsen',
  'rbb fernsehen Berlin': 'rbb24 Abendschau',
  'SWR Fernsehen BW': 'SWR Aktuell Baden-Württemberg',
  'WDR Fernsehen Köln': 'Lokalzeit aus Köln'
};

// [id, number, name, family, free]
const CHANNELS = [
  ['259549736360', 1, 'Das Erste', 'ard', true],
  ['262264872014', 2, 'ZDF', 'zdf', true],
  ['259549736358', 3, 'RTL', 'rtl', true],
  ['262270504164', 4, 'SAT.1', 'sat1', true],
  ['262270504165', 5, 'ProSieben', 'pro7', true],
  ['262282280173', 6, 'VOX', 'vox', true],
  ['262280744415', 7, 'Kabel Eins', 'kabel1', true],
  ['262277160057', 8, 'RTLZWEI', 'rtl2', true],
  ['262277160060', 9, 'Super RTL', 'kids', true],
  ['262281768126', 10, 'KiKA', 'kids', true],
  ['262730280155', 12, '3sat', 'culture', true],
  ['262731304145', 13, 'WELT', 'news', true],
  ['262731304143', 14, 'ntv', 'news', true],
  ['262729768199', 15, 'phoenix', 'news', true],
  ['389266472168', 16, 'TELE 5', 'tele5', true],
  ['262729768194', 17, 'ZDFneo', 'neo', true],
  ['262730792005', 21, 'BR Fernsehen Süd', 'third', true],
  ['274350120288', 25, 'hr-fernsehen', 'third', true],
  ['274352168018', 27, 'MDR-Fernsehen Sachsen', 'third', true],
  ['274352679975', 29, 'NDR Fernsehen Niedersachsen', 'third', true],
  ['274351656123', 31, 'rbb fernsehen Berlin', 'third', true],
  ['274350120291', 37, 'SWR Fernsehen BW', 'third', true],
  ['262729768202', 39, 'WDR Fernsehen Köln', 'third', true],
  ['389265960220', 91, 'N24 Doku', 'news', true],
  ['389264424234', 92, 'Welt der Wunder', 'culture', true],
  ['389263912242', 821, 'Sky Sport 1', 'sport', false]
];

function demoChannels() {
  return CHANNELS.map(([id, num, name, , free]) => ({ id, name, num, hd: true, free, group: '', logo: null, logoDark: null }));
}

/* ---------- deterministic generator ---------- */

function seed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function toListing(item, start, rnd, isPrime = false) {
  const [title, cat, genre, minutes, desc, subs, year, country] = item;
  const series = cat === SE;
  return {
    start,
    end: start + minutes * 60000,
    title,
    sub: subs && subs.length ? subs[Math.floor(rnd() * subs.length)] : '',
    desc,
    type: cat === S ? 'movie' : 'episode',
    catCode: CODE[cat],
    cat,
    genres: [genre],
    year: year || (cat === S ? 2000 + Math.floor(rnd() * 25) : null),
    country: country || 'DE',
    season: series ? 1 + Math.floor(rnd() * 12) : null,
    episode: series ? 1 + Math.floor(rnd() * 24) : null,
    rating: null,
    tip: isPrime && (cat === S || cat === SP) && rnd() < 0.5 ? 'tipp' : null
  };
}

function buildDay(ch, dayKey) {
  const [id, , name, famKey] = ch;
  const fam = FAMILIES[famKey];
  const rnd = seed(id + dayKey);
  const [y, m, d] = dayKey.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).getDay();
  const at = hm => {
    const [hh, mm] = hm.split(':').map(Number);
    return new Date(y, m - 1, d + (hh < 5 ? 1 : 0), hh, mm).getTime();
  };
  const dayStart = at('05:00');
  const dayEnd = new Date(y, m - 1, d + 1, 5).getTime();

  const anchors = (fam.anchors || []).map(([hm, item]) => ({ t: at(hm), item }));
  if (fam.hourly) for (let h = 6; h < 29; h++) anchors.push({ t: new Date(y, m - 1, d, h).getTime(), item: fam.hourly });
  if (REGIONAL[name]) anchors.push({ t: at('19:30'), item: NEWS(REGIONAL[name], 30) });
  const prime = weekday === 0 && famKey === 'ard' ? fam.prime[0] : fam.prime[Math.floor(rnd() * fam.prime.length)];
  anchors.push({ t: at('20:15'), item: prime, prime: true });
  anchors.sort((a, b) => a.t - b.t);

  const out = [];
  let t = dayStart;
  let last = -1;
  const fill = until => {
    while (until - t >= 5 * 60000) {
      let i = Math.floor(rnd() * fam.pool.length);
      if (i === last && fam.pool.length > 1) i = (i + 1) % fam.pool.length;
      last = i;
      const l = toListing(fam.pool[i], t, rnd);
      l.end = Math.min(l.end, until);
      out.push(l);
      t = l.end;
    }
    if (t < until && out.length) out[out.length - 1].end = until; // stretch over a tiny gap
    t = until;
  };

  for (const a of anchors) {
    if (a.t < t) continue;
    fill(a.t);
    const l = toListing(a.item, a.t, rnd, a.prime);
    const next = anchors.find(b => b.t > a.t);
    if (next) l.end = Math.min(l.end, next.t);
    out.push(l);
    t = l.end;
  }
  fill(dayEnd);
  return out;
}

const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function demoSchedules(ids, from, to) {
  const result = new Map();
  for (const id of ids) {
    const ch = CHANNELS.find(c => c[0] === id);
    if (!ch) {
      result.set(id, []);
      continue;
    }
    const listings = [];
    // the TV day containing `from`, plus any following days up to `to`
    const first = new Date(from - 5 * 3600_000);
    for (let d = new Date(first.getFullYear(), first.getMonth(), first.getDate()); d.getTime() < to; d.setDate(d.getDate() + 1)) {
      listings.push(...buildDay(ch, dayKey(d)));
    }
    result.set(id, listings.filter(l => l.end > from && l.start < to));
  }
  return result;
}

(globalThis.Flimmer ||= {}).demo = { demoChannels, demoSchedules };
})();
