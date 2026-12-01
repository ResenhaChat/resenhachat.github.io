sap.ui.define([], function () {
  "use strict";

  /** Tupla: [emoji, "nome, palavras-chave pt", "name, en keywords"]. O primeiro termo antes da vírgula é o nome exibido. */

  const EMOJI_CATEGORIES = [{
    key: "smileys",
    labelKey: "emojiCatSmileys",
    glyph: "😀"
  }, {
    key: "people",
    labelKey: "emojiCatPeople",
    glyph: "👍"
  }, {
    key: "hearts",
    labelKey: "emojiCatHearts",
    glyph: "❤️"
  }, {
    key: "animals",
    labelKey: "emojiCatAnimals",
    glyph: "🐶"
  }, {
    key: "food",
    labelKey: "emojiCatFood",
    glyph: "🍕"
  }, {
    key: "activities",
    labelKey: "emojiCatActivities",
    glyph: "⚽"
  }, {
    key: "travel",
    labelKey: "emojiCatTravel",
    glyph: "✈️"
  }, {
    key: "objects",
    labelKey: "emojiCatObjects",
    glyph: "💡"
  }, {
    key: "symbols",
    labelKey: "emojiCatSymbols",
    glyph: "🔣"
  }];
  const RAW = {
    smileys: [["😀", "rosto sorrindo, feliz, alegre", "grinning face, happy, smile"], ["😃", "sorriso largo, feliz", "smiling face, happy"], ["😄", "sorriso, alegria", "smile, joy"], ["😁", "sorriso com dentes, radiante", "beaming, grin"], ["😆", "rindo, gargalhada", "laughing, lol"], ["😅", "suor, alívio, risada", "sweat smile, relief"], ["🤣", "rolando de rir, muito engraçado", "rofl, rolling laughing"], ["😂", "chorando de rir, risada", "joy, tears of joy, laugh"], ["🙂", "sorriso leve", "slight smile"], ["🙃", "invertido, ironia", "upside down, sarcasm"], ["😉", "piscadinha, brincadeira", "wink, flirt"], ["😊", "sorriso tímido, feliz", "blush, smiling eyes"], ["😇", "anjo, inocente", "angel, innocent"], ["🥰", "apaixonado, carinho", "love, adoring, hearts"], ["😍", "olhos de coração, adorei", "heart eyes, love"], ["🤩", "deslumbrado, uau", "star struck, wow"], ["😘", "beijo, mandando beijo", "kiss, blowing kiss"], ["😋", "delicioso, nham, saboroso", "yum, delicious, tasty"], ["😜", "língua, brincalhão", "winking tongue, playful"], ["🤪", "louco, maluco, zoeira", "zany, crazy"], ["🤑", "dinheiro, rico", "money mouth, rich"], ["🤗", "abraço, acolhedor", "hug, hugging"], ["🤭", "mão na boca, segredo", "giggle, oops"], ["🤫", "silêncio, shhh", "shush, quiet"], ["🤔", "pensando, dúvida", "thinking, hmm"], ["🤐", "boca fechada, segredo", "zipper mouth, secret"], ["🤨", "desconfiado, sobrancelha", "raised eyebrow, suspicious"], ["😐", "neutro, sem graça", "neutral, meh"], ["😑", "sem expressão, tanto faz", "expressionless"], ["😶", "sem palavras, mudo", "speechless, silent"], ["😏", "sorrisinho, malicioso", "smirk"], ["😒", "cara de tédio, impaciente", "unamused, bored"], ["🙄", "revirar os olhos", "eye roll, whatever"], ["😬", "constrangido, careta", "grimace, awkward"], ["😌", "aliviado, tranquilo", "relieved, calm"], ["😔", "pensativo, triste", "pensive, sad"], ["😴", "dormindo, sono", "sleeping, zzz"], ["😷", "máscara, doente", "mask, sick"], ["🤒", "febre, doente", "fever, thermometer"], ["🤢", "enjoado, nojo", "nauseated, sick"], ["🤮", "vomitando, nojento", "vomit, puke"], ["🥵", "com calor, quente", "hot, sweating"], ["🥶", "com frio, congelando", "cold, freezing"], ["🥴", "tonto, bêbado", "woozy, dizzy"], ["🤯", "cabeça explodindo, chocado", "mind blown, shocked"], ["🥳", "festa, comemoração", "party, celebrate"], ["😎", "óculos escuros, legal", "cool, sunglasses"], ["🤓", "nerd, estudioso", "nerd, geek"], ["😕", "confuso, desconfiado", "confused"], ["😟", "preocupado", "worried"], ["😮", "surpreso, uau", "open mouth, surprised"], ["😲", "espantado, impressionado", "astonished"], ["😳", "envergonhado, corado", "flushed, embarrassed"], ["🥺", "pidinchão, por favor, carente", "pleading, puppy eyes"], ["😢", "chorando, triste", "crying, sad"], ["😭", "chorando muito, soluçando", "loudly crying, sob"], ["😱", "medo, susto, chocado", "scream, fear"], ["😖", "frustrado, aflito", "confounded"], ["😞", "decepcionado", "disappointed"], ["😩", "cansado, exausto", "weary, tired"], ["😤", "bufando, determinado", "triumph, huff"], ["😡", "bravo, raiva", "angry, rage"], ["🤬", "xingando, palavrão, muito bravo", "cursing, swearing"], ["😈", "diabinho, travesso", "smiling devil, devil"], ["💀", "caveira, morto de rir", "skull, dead"], ["💩", "cocô, trapalhada", "poop, pile of poo"], ["🤡", "palhaço", "clown"], ["👻", "fantasma, buu", "ghost, boo"], ["👽", "alien, extraterrestre", "alien"], ["🤖", "robô", "robot"]],
    people: [["👍", "joinha, legal, positivo, ok", "thumbs up, like, ok"], ["👎", "não gostei, negativo", "thumbs down, dislike"], ["👌", "perfeito, ok, tudo certo", "ok hand, perfect"], ["✌️", "paz, vitória", "victory, peace"], ["🤞", "torcendo, dedos cruzados", "crossed fingers, luck"], ["🤟", "eu te amo, rock", "love you gesture"], ["🤘", "rock, chifrinho", "sign of horns, rock"], ["🤙", "me liga, shaka", "call me, shaka"], ["👈", "para a esquerda", "backhand left"], ["👉", "para a direita, aponto", "backhand right, point"], ["👆", "para cima, aponto", "index up, point up"], ["👇", "para baixo, aponto", "index down, point down"], ["✋", "mão levantada, pare, oi", "raised hand, stop, high five"], ["🤚", "mão aberta", "raised back of hand"], ["🖐️", "mão aberta, cinco dedos", "hand splayed"], ["👋", "tchau, oi, aceno", "wave, hello, bye"], ["🤏", "pouquinho, um pouco", "pinched fingers, tiny"], ["👏", "palmas, parabéns, bravo", "clap, applause"], ["🙌", "comemorando, glória", "raising hands, hooray"], ["👐", "mãos abertas", "open hands"], ["🤲", "palmas para cima, pedido", "palms up, prayer"], ["🤝", "aperto de mão, acordo", "handshake, deal"], ["🙏", "obrigado, por favor, rezando", "pray, thanks, please"], ["✍️", "escrevendo", "writing"], ["💪", "força, músculo, bora", "flexed biceps, strong"], ["🦾", "braço mecânico", "mechanical arm"], ["👀", "olhando, olhos", "eyes, looking"], ["🧠", "cérebro, inteligência", "brain, smart"], ["👄", "boca, beijo", "mouth, lips"], ["👶", "bebê", "baby"], ["🧑", "pessoa", "person"], ["👨", "homem", "man"], ["👩", "mulher", "woman"], ["🧔", "barbudo", "bearded person"], ["👴", "idoso", "old man"], ["👵", "idosa", "old woman"], ["🙋", "levantando a mão, presente", "raising hand, here"], ["🙇", "reverência, desculpa", "bowing, apology"], ["🤦", "palma na testa, que vergonha", "facepalm"], ["🤷", "dando de ombros, não sei", "shrug, dunno"], ["👮", "policial", "police officer"], ["👷", "operário, obras", "construction worker"], ["🧑‍💻", "programador, dev", "technologist, developer"], ["🧑‍🎓", "estudante, formando", "student, graduate"], ["🦸", "super-herói", "superhero"], ["🧙", "mago, bruxo", "mage, wizard"]],
    hearts: [["❤️", "coração, amor, vermelho", "red heart, love"], ["🧡", "coração laranja", "orange heart"], ["💛", "coração amarelo", "yellow heart"], ["💚", "coração verde", "green heart"], ["💙", "coração azul", "blue heart"], ["💜", "coração roxo", "purple heart"], ["🖤", "coração preto", "black heart"], ["🤍", "coração branco", "white heart"], ["🤎", "coração marrom", "brown heart"], ["💔", "coração partido, mágoa", "broken heart"], ["❣️", "coração de exclamação", "heart exclamation"], ["💕", "dois corações, carinho", "two hearts, love"], ["💞", "corações girando", "revolving hearts"], ["💓", "coração pulsando", "beating heart"], ["💗", "coração crescendo", "growing heart"], ["💖", "coração brilhando", "sparkling heart"], ["💘", "coração com flecha, paixão", "heart with arrow, cupid"], ["💝", "coração com laço, presente", "heart with ribbon"], ["💟", "enfeite de coração", "heart decoration"]],
    animals: [["🐶", "cachorro, cão, pet", "dog, puppy"], ["🐱", "gato, gatinho, pet", "cat, kitty"], ["🐭", "rato, camundongo", "mouse"], ["🐹", "hamster", "hamster"], ["🐰", "coelho", "rabbit, bunny"], ["🦊", "raposa", "fox"], ["🐻", "urso", "bear"], ["🐼", "panda", "panda"], ["🐨", "coala", "koala"], ["🐯", "tigre", "tiger"], ["🦁", "leão", "lion"], ["🐮", "vaca", "cow"], ["🐷", "porco, porquinho", "pig"], ["🐸", "sapo", "frog"], ["🐵", "macaco", "monkey"], ["🙈", "macaco vendo nada, vergonha", "see no evil monkey"], ["🙉", "macaco sem ouvir", "hear no evil monkey"], ["🙊", "macaco sem falar", "speak no evil monkey"], ["🐔", "galinha", "chicken"], ["🐧", "pinguim", "penguin"], ["🐦", "passarinho, pássaro", "bird"], ["🦆", "pato", "duck"], ["🦅", "águia", "eagle"], ["🦉", "coruja", "owl"], ["🦇", "morcego", "bat"], ["🐺", "lobo", "wolf"], ["🐴", "cavalo", "horse"], ["🦄", "unicórnio", "unicorn"], ["🐝", "abelha", "bee"], ["🦋", "borboleta", "butterfly"], ["🐌", "caracol", "snail"], ["🐞", "joaninha", "ladybug"], ["🐢", "tartaruga", "turtle"], ["🐍", "cobra, serpente", "snake"], ["🦎", "lagarto", "lizard"], ["🐙", "polvo", "octopus"], ["🦀", "caranguejo", "crab"], ["🐠", "peixe tropical", "tropical fish"], ["🐬", "golfinho", "dolphin"], ["🐳", "baleia", "whale"], ["🦈", "tubarão", "shark"], ["🐘", "elefante", "elephant"], ["🌸", "flor de cerejeira, flor", "cherry blossom, flower"], ["🌹", "rosa, flor", "rose"], ["🌻", "girassol", "sunflower"], ["🌷", "tulipa", "tulip"], ["🌱", "broto, planta", "seedling, plant"], ["🌲", "pinheiro, árvore", "evergreen tree"], ["🌳", "árvore", "deciduous tree"], ["🌴", "palmeira, praia", "palm tree"], ["🍀", "trevo, sorte", "four leaf clover, luck"], ["🍂", "folha caindo, outono", "fallen leaf, autumn"], ["🌙", "lua, noite", "moon, crescent"], ["⭐", "estrela", "star"], ["🌞", "sol, dia", "sun face"], ["🌈", "arco-íris", "rainbow"], ["⚡", "raio, energia", "lightning, zap"], ["🔥", "fogo, quente, top", "fire, hot, lit"], ["💧", "gota, água", "droplet, water"], ["🌊", "onda, mar", "wave, ocean"]],
    food: [["🍎", "maçã", "apple"], ["🍐", "pera", "pear"], ["🍊", "laranja, tangerina", "tangerine, orange"], ["🍋", "limão", "lemon"], ["🍌", "banana", "banana"], ["🍉", "melancia", "watermelon"], ["🍇", "uva", "grapes"], ["🍓", "morango", "strawberry"], ["🍒", "cereja", "cherries"], ["🍑", "pêssego", "peach"], ["🥭", "manga", "mango"], ["🍍", "abacaxi", "pineapple"], ["🥝", "kiwi", "kiwi"], ["🍅", "tomate", "tomato"], ["🥑", "abacate", "avocado"], ["🥦", "brócolis, verdura", "broccoli"], ["🥕", "cenoura", "carrot"], ["🌽", "milho", "corn"], ["🥔", "batata", "potato"], ["🍞", "pão", "bread"], ["🥐", "croissant", "croissant"], ["🧀", "queijo", "cheese"], ["🥚", "ovo", "egg"], ["🍳", "ovo frito, fritada", "cooking, fried egg"], ["🥓", "bacon", "bacon"], ["🍔", "hambúrguer", "hamburger"], ["🍟", "batata frita", "fries"], ["🍕", "pizza", "pizza"], ["🌭", "cachorro-quente", "hot dog"], ["🌮", "taco", "taco"], ["🥗", "salada", "salad"], ["🍝", "macarrão, espaguete", "spaghetti, pasta"], ["🍜", "lámen, sopa", "noodles, ramen"], ["🍣", "sushi", "sushi"], ["🍤", "camarão empanado", "fried shrimp"], ["🍙", "bolinho de arroz", "rice ball"], ["🍚", "arroz", "cooked rice"], ["🍦", "sorvete", "ice cream"], ["🍰", "bolo, fatia de bolo", "cake, shortcake"], ["🎂", "bolo de aniversário, parabéns", "birthday cake"], ["🍫", "chocolate", "chocolate"], ["🍩", "rosquinha, donut", "donut"], ["🍪", "biscoito, bolacha", "cookie"], ["☕", "café, cafézinho", "coffee, tea"], ["🍺", "cerveja, chopp", "beer"], ["🍻", "brindar, saúde, cerveja", "cheers, beers"], ["🥂", "brinde, champanhe", "clink glasses, toast"], ["🍷", "vinho", "wine"], ["🥤", "copo com canudo, refrigerante", "soda, cup with straw"]],
    activities: [["⚽", "futebol, bola", "soccer, football"], ["🏀", "basquete", "basketball"], ["🏈", "futebol americano", "american football"], ["⚾", "beisebol", "baseball"], ["🎾", "tênis", "tennis"], ["🏐", "vôlei", "volleyball"], ["🏓", "ping pong, tênis de mesa", "ping pong"], ["🥊", "boxe, luta", "boxing glove"], ["🥋", "artes marciais", "martial arts"], ["⛳", "golfe", "golf"], ["🎣", "pescaria", "fishing"], ["🏆", "troféu, campeão", "trophy, champion"], ["🥇", "medalha de ouro, primeiro lugar", "gold medal, first"], ["🥈", "medalha de prata", "silver medal"], ["🥉", "medalha de bronze", "bronze medal"], ["🎯", "alvo, acertei", "bullseye, target"], ["🎮", "videogame, jogo", "video game, controller"], ["🎲", "dado, jogo", "game die, dice"], ["🎸", "guitarra, rock", "guitar"], ["🎹", "piano, teclado", "piano, keyboard"], ["🎺", "trompete", "trumpet"], ["🥁", "bateria", "drum"], ["🎤", "microfone, cantar", "microphone, sing"], ["🎧", "fones de ouvido, música", "headphones, music"], ["🎨", "pintura, arte", "artist palette, art"], ["🎬", "claquete, filme", "clapper board, movie"], ["🎉", "festa, confete, parabéns", "party popper, tada"], ["🎈", "balão, festa", "balloon"], ["🎁", "presente", "gift"], ["🎃", "abóbora, halloween", "jack o lantern"], ["🎄", "árvore de natal, natal", "christmas tree"], ["✨", "brilho, mágica, destaque", "sparkles, magic"], ["🎓", "formatura, diploma", "graduation cap"]],
    travel: [["🚗", "carro", "car, automobile"], ["🚕", "táxi", "taxi"], ["🚌", "ônibus", "bus"], ["🚓", "viatura, polícia", "police car"], ["🚑", "ambulância", "ambulance"], ["🚒", "bombeiros, caminhão de bombeiro", "fire engine"], ["🚲", "bicicleta", "bicycle"], ["🛴", "patinete", "kick scooter"], ["🏍️", "moto", "motorcycle"], ["🚂", "trem, locomotiva", "locomotive, train"], ["✈️", "avião, viagem", "airplane, flight"], ["🚀", "foguete, lançamento, rápido", "rocket, launch"], ["🛸", "disco voador, ufo", "flying saucer"], ["🚁", "helicóptero", "helicopter"], ["⛵", "barco, veleiro", "sailboat"], ["🚤", "lancha", "speedboat"], ["🏠", "casa", "house"], ["🏢", "prédio, escritório", "office building"], ["🏥", "hospital", "hospital"], ["🏫", "escola", "school"], ["🏰", "castelo", "castle"], ["🗼", "torre de Tóquio", "tokyo tower"], ["🗽", "estátua da liberdade", "statue of liberty"], ["⛪", "igreja", "church"], ["🌋", "vulcão", "volcano"], ["🏔️", "montanha, neve", "snowy mountain"], ["🏖️", "praia, férias", "beach, vacation"], ["🏕️", "acampamento", "camping"], ["🌃", "noite estrelada, cidade", "night with stars"], ["🌉", "ponte, cidade à noite", "bridge at night"], ["🗺️", "mapa", "world map"]],
    objects: [["⌚", "relógio, pulseira", "watch"], ["📱", "celular, smartphone", "mobile phone"], ["💻", "notebook, computador", "laptop, computer"], ["⌨️", "teclado", "keyboard"], ["🖥️", "monitor, desktop", "desktop computer"], ["🖨️", "impressora", "printer"], ["💾", "disquete, salvar", "floppy disk, save"], ["📷", "câmera, foto", "camera"], ["🎥", "filmadora, vídeo", "movie camera, video"], ["📺", "televisão, tv", "television"], ["📻", "rádio", "radio"], ["⏰", "despertador, alarme", "alarm clock"], ["⌛", "ampulheta, tempo", "hourglass, time"], ["🔋", "bateria, carga", "battery"], ["🔌", "tomada, plugue", "electric plug"], ["💡", "lâmpada, ideia", "light bulb, idea"], ["🔦", "lanterna", "flashlight"], ["💰", "dinheiro, saco de dinheiro", "money bag"], ["💳", "cartão, pagamento", "credit card"], ["💎", "diamante, joia", "gem stone"], ["🔧", "chave inglesa, conserto", "wrench"], ["🔨", "martelo", "hammer"], ["⚙️", "engrenagem, configuração", "gear, settings"], ["🔬", "microscópio, ciência", "microscope"], ["🔭", "telescópio", "telescope"], ["📚", "livros, estudar", "books"], ["📖", "livro aberto, leitura", "open book"], ["✏️", "lápis, escrever", "pencil"], ["📝", "anotação, memorando", "memo, note"], ["📌", "alfinete, fixado", "pushpin"], ["📎", "clipe, anexo", "paperclip, attachment"], ["🔒", "cadeado, trancado", "lock"], ["🔑", "chave", "key"], ["📦", "pacote, caixa", "package"], ["📅", "calendário, data", "calendar"], ["📊", "gráfico, barras", "bar chart"], ["📈", "gráfico subindo, crescimento", "chart increasing"], ["📉", "gráfico caindo", "chart decreasing"], ["📁", "pasta", "file folder"], ["🗑️", "lixeira, apagar", "wastebasket, trash"], ["🔔", "sino, notificação", "bell, notification"]],
    symbols: [["✅", "certo, feito, check", "check mark, done"], ["❌", "errado, cancelar, x", "cross mark, no"], ["❗", "exclamação, atenção", "exclamation"], ["❓", "interrogação, dúvida", "question"], ["‼️", "dupla exclamação, urgente", "double exclamation"], ["⭕", "círculo vermelho", "hollow red circle"], ["🚫", "proibido", "prohibited"], ["💯", "cem, perfeito", "hundred points"], ["🔴", "círculo vermelho", "red circle"], ["🟠", "círculo laranja", "orange circle"], ["🟡", "círculo amarelo", "yellow circle"], ["🟢", "círculo verde", "green circle"], ["🔵", "círculo azul", "blue circle"], ["🟣", "círculo roxo", "purple circle"], ["⚫", "círculo preto", "black circle"], ["⚪", "círculo branco", "white circle"], ["➕", "mais", "plus"], ["➖", "menos", "minus"], ["➗", "dividir", "divide"], ["✖️", "multiplicar, vezes", "multiply"], ["♻️", "reciclar", "recycle"], ["⚠️", "aviso, atenção", "warning"], ["🆗", "ok, botão ok", "ok button"], ["🆕", "novo", "new"], ["🆙", "acima, up", "up button"], ["🔝", "topo, em cima", "top arrow"], ["➡️", "seta para a direita", "right arrow"], ["⬅️", "seta para a esquerda", "left arrow"], ["⬆️", "seta para cima", "up arrow"], ["⬇️", "seta para baixo", "down arrow"], ["🔁", "repetir, repetição", "repeat"], ["▶️", "play, reproduzir", "play button"], ["⏸️", "pausa", "pause button"], ["💬", "balão de fala, mensagem", "speech balloon, chat"], ["💭", "balão de pensamento", "thought balloon"], ["🔇", "mudo, sem som", "muted speaker"], ["🔈", "alto-falante, volume baixo", "speaker low volume"], ["🔊", "alto-falante, volume alto", "speaker high volume"], ["🔕", "sino desligado, silêncio", "bell with slash"]]
  };
  const ALL_ENTRIES = Object.entries(RAW).flatMap(([category, tuples]) => tuples.map(([char, pt, en]) => ({
    char,
    name: {
      pt: firstTerm(pt),
      en: firstTerm(en)
    },
    keywords: `${pt}, ${en}`,
    category: category
  })));
  const BY_CHAR = new Map(ALL_ENTRIES.map(entry => [entry.char, entry]));
  const MAX_SEARCH_RESULTS = 60;
  const SEARCH_INDEX = ALL_ENTRIES.map(entry => ({
    entry,
    haystack: normalize(`${entry.name.pt} ${entry.name.en} ${entry.keywords}`)
  }));
  function firstTerm(keywords) {
    return keywords.split(",")[0].trim();
  }

  /** Nome exibido no idioma do usuário (pt ou en). */
  function emojiName(entry, language) {
    return language.startsWith("pt") ? entry.name.pt : entry.name.en;
  }
  function emojisOfCategory(key) {
    return ALL_ENTRIES.filter(entry => entry.category === key);
  }
  function findEmoji(char) {
    return BY_CHAR.get(char);
  }

  /** Busca sem acento e sem caixa em nome e palavras-chave de pt e en; o índice normalizado é calculado uma vez. */
  function searchEmojis(term) {
    const needle = normalize(term);
    if (!needle) {
      return [];
    }
    return SEARCH_INDEX.filter(indexed => indexed.haystack.includes(needle)).slice(0, MAX_SEARCH_RESULTS).map(indexed => indexed.entry);
  }
  function normalize(value) {
    return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  }
  var __exports = {
    __esModule: true
  };
  __exports.EMOJI_CATEGORIES = EMOJI_CATEGORIES;
  __exports.emojiName = emojiName;
  __exports.emojisOfCategory = emojisOfCategory;
  __exports.findEmoji = findEmoji;
  __exports.searchEmojis = searchEmojis;
  return __exports;
});
//# sourceMappingURL=emojiData-dbg.js.map
