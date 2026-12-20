/* Taloric 기능 소개: 세 시안이 같이 쓰는 글과 아이콘.
   글 배열 순서는 늘 [한국어, English, Español, 日本語, Français].
   기능 목록 근거: taloric 저장소 docs/help/*.md, docs/help/not-yet.md (2026-12-13, 3f55786).
   b: 'login' = 로그인해야 돼요. */
window.TL = {
  langs: [['ko', '한국어'], ['en', 'English'], ['es', 'Español'], ['ja', '日本語'], ['fr', 'Français']],
  app: 'https://taloric.frenchfries777.com/',

  ui: {
    tagline: ['나를 기억하고, 일을 끝내 주는 AI', 'The AI that remembers you and gets it done', 'La IA que te recuerda y termina el trabajo', 'あなたを覚えて、やり遂げるAI', 'L\'IA qui se souvient de vous et termine le travail'],
    lead: ['물어보면 출처까지 들고 오고, 파일은 읽고 만들고, 귀찮은 일은 대신 해요.', 'Answers with sources, files read and made for you, and the chores off your plate.', 'Respuestas con fuentes, archivos leídos y creados, y las tareas pesadas fuera de tu lista.', '出典つきで答えて、ファイルは読んで作って、面倒なことは代わりにやります。', 'Des réponses sourcées, des fichiers lus et créés, et les corvées en moins.'],
    open: ['Taloric 열기', 'Open Taloric', 'Abrir Taloric', 'Taloricを開く', 'Ouvrir Taloric'],
    noLogin: ['질문하기는 로그인 없이 바로 돼요', 'Asking works right away, no sign-in', 'Preguntar funciona al instante, sin iniciar sesión', '質問はログインなしですぐ使えます', 'Poser une question marche tout de suite, sans connexion'],
    see: ['할 수 있는 일 보기', 'See what it can do', 'Ver lo que puede hacer', 'できることを見る', 'Voir ce qu’il sait faire'],
    featTitle: ['Taloric이 할 수 있는 일', 'What Taloric can do', 'Lo que Taloric puede hacer', 'Taloricにできること', 'Ce que Taloric sait faire'],
    howTitle: ['어떻게 답변하나요?', 'How does it answer?', '¿Cómo responde?', 'どうやって答えるの？', 'Comment répond-il ?'],
    costTitle: ['비용 비교', 'Cost comparison', 'Comparación de costes', 'コスト比較', 'Comparaison des coûts'],
    costUnit: ['답변 1,000번 비용 (USD)', 'Cost per 1,000 answers (USD)', 'Coste de 1.000 respuestas (USD)', '回答1,000回のコスト (USD)', 'Coût de 1 000 réponses (USD)'],
    everywhere: ['어디서나 편하게', 'Comfortable anywhere', 'Cómodo en cualquier lugar', 'どこでも快適に', 'Agréable partout'],
    login: ['로그인', 'Sign-in', 'Sesión', 'ログイン', 'Connexion'],
    loginNote: ['로그인 표시가 있는 건 Frenchfries777 계정이나 구글로 로그인하면 써요.', 'Anything marked Sign-in opens with a Frenchfries777 or Google account.', 'Lo marcado con Sesión se abre con una cuenta de Frenchfries777 o Google.', 'ログイン表示のものは、Frenchfries777かGoogleでログインすると使えます。', 'Ce qui est marqué Connexion s’ouvre avec un compte Frenchfries777 ou Google.'],
    search: ['기능 찾기 (예: PDF, 그림, 알림)', 'Find a feature (e.g. PDF, image, alert)', 'Buscar función (p. ej. PDF, imagen, aviso)', '機能を探す（例：PDF、画像、通知）', 'Chercher (ex. PDF, image, alerte)'],
    all: ['전체', 'All', 'Todo', 'すべて', 'Tout'],
    count: ['{n}가지', '{n} features', '{n} funciones', '{n}件', '{n} fonctions'],
    none: ['찾는 기능이 없어요. 다른 말로 찾아보세요.', 'Nothing found. Try another word.', 'No hay resultados. Prueba otra palabra.', '見つかりません。別の言葉で探してください。', 'Rien trouvé. Essayez un autre mot.'],
    onlyFree: ['로그인 없이 되는 것만', 'Only without sign-in', 'Solo sin sesión', 'ログイン不要のみ', 'Sans connexion seulement'],
    demo: ['예시 화면이에요. 실제 답은 질문과 자료에 따라 달라져요.', 'Sample screen. Real answers depend on your question and the sources.', 'Pantalla de ejemplo. Las respuestas reales dependen de tu pregunta y las fuentes.', 'サンプル画面です。実際の答えは質問と資料によって変わります。', 'Écran d’exemple. Les vraies réponses dépendent de la question et des sources.'],
    you: ['나', 'You', 'Tú', 'あなた', 'Vous'],
    lang: ['언어', 'Language', 'Idioma', '言語', 'Langue'],
    footer: ['Taloric은 Frenchfries777이 만들고 있어요.', 'Taloric is made by Frenchfries777.', 'Taloric lo hace Frenchfries777.', 'TaloricはFrenchfries777が作っています。', 'Taloric est créé par Frenchfries777.'],
    privacy: ['개인정보 처리방침', 'Privacy', 'Privacidad', 'プライバシー', 'Confidentialité'],
    terms: ['이용약관', 'Terms', 'Términos', '利用規約', 'Conditions'],
    sources: ['출처', 'Sources', 'Fuentes', '出典', 'Sources']
  },

  /* 8x8 픽셀 아이콘: g = 초록, l = 연두, k = 검정, . = 빈칸 */
  icons: {
    ask: ['.gggggg.', 'gllllllg', 'glkllklg', 'gllllllg', 'glkkkklg', 'gllllllg', '.gggggg.', '..gg....'],
    files: ['gggggg..', 'gllllgg.', 'glkkklgg', 'gllllllg', 'glkkkklg', 'gllllllg', 'glkkkklg', 'gggggggg'],
    make: ['......lg', '.....lg.', '....lg..', '...lg...', '..gg....', '.ggg....', 'gggk....', 'gk......'],
    memory: ['..gggg..', '.gllllg.', 'gllkklgg', 'glkllklg', 'glkllklg', 'gllkklgg', '.gllllg.', '..gggg..'],
    doit: ['...gg...', '..glg...', '.gllgggg', 'glllllkg', 'glllllkg', '.gllgggg', '..glg...', '...gg...'],
    watch: ['........', '..gggg..', '.gllllg.', 'glkkkklg', 'glkllklg', 'glkkkklg', '.gllllg.', '..gggg..'],
    connect: ['gg....gg', 'glg..glg', '.glgggl.', '..gllg..', '..glgg..', '.ggglg..', 'glg..glg', 'gg....gg'],
    meeting: ['.gg..gg.', 'gllggllg', 'gllggllg', '.gg..gg.', '...gg...', '..gllg..', '..gllg..', '...gg...'],
    games: ['........', '.gggggg.', 'glkllllg', 'kkklllkg', 'glkllklg', 'gllllllg', '.gg..gg.', '........'],
    ev: ['..gggg..', '.gkkkkg.', '.gllllg.', '.gllllg.', '.gllllg.', '.gllllg.', '.gkllkg.', '..gggg..'],
    dev: ['........', '.g....g.', 'gl....lg', 'l..kk..l', 'l..kk..l', 'gl....lg', '.g....g.', '........']
  },

  groups: [
    {
      id: 'ask',
      t: ['출처 달고 답해요', 'Answers with receipts', 'Respuestas con fuentes', '出典つきで答える', 'Des réponses sourcées'],
      d: ['아는 척 안 해요. 찾아 읽고, 출처 붙여서 답해요.', 'No bluffing. It looks things up and shows you where the answer came from.', 'Nada de inventar. Lo busca y te enseña de dónde sale la respuesta.', '知ったかぶりはしません。調べて、出典つきで答えます。', 'Pas de bluff. Il cherche, puis vous montre d’où vient la réponse.'],
      items: [
        { t: ['출처 카드와 근거 보기', 'Source cards and evidence view', 'Tarjetas de fuente y vista de evidencias', '出典カードと根拠表示', 'Cartes de sources et preuves'], b: '' },
        { t: ['위키백과·MDN·우리말샘이 든 서고', 'Library with Wikipedia, MDN and more', 'Biblioteca con Wikipedia, MDN y más', 'Wikipedia・MDNなどが入った書庫', 'Bibliothèque avec Wikipédia, MDN, etc.'], b: '' },
        { t: ['깊게 조사해서 보고서로', 'Deep research into a report', 'Investigación a fondo en un informe', '深く調べてレポートに', 'Recherche approfondie en rapport'], b: '' },
        { t: ['보낸 링크 읽기', 'Reading links you send', 'Leer enlaces que envías', '送ったリンクを読む', 'Lire les liens envoyés'], b: '' }
      ],
      ex: {
        q: ['조선 세종 때 만든 측우기는 뭐에 썼어?', 'What was the Joseon rain gauge used for?', '¿Para qué servía el pluviómetro de Joseon?', '朝鮮の測雨器は何に使われた？', 'À quoi servait le pluviomètre de Joseon ?'],
        a: ['비가 얼마나 왔는지 재서 농사와 세금 계획에 썼어요. 지방마다 같은 크기로 두고 잰 값을 서울로 보고하게 했어요.', 'To measure how much rain fell, for farming and tax planning. Each region used the same size and reported its readings to the capital.', 'Para medir la lluvia caída y planificar cultivos e impuestos. Cada región usaba el mismo tamaño y enviaba sus datos a la capital.', '降った雨の量を測り、農業や税の計画に使いました。各地で同じ大きさのものを置き、測った値を都へ報告させました。', 'À mesurer la pluie tombée, pour l’agriculture et les impôts. Chaque région avait le même modèle et envoyait ses relevés à la capitale.'],
        src: ['위키백과 · 측우기', 'Wikipedia · Cheugugi', 'Wikipedia · Cheugugi', 'Wikipedia · 測雨器', 'Wikipédia · Cheugugi']
      }
    },
    {
      id: 'files',
      t: ['던지면 다 읽어요', 'Drop it, it reads it', 'Suéltalo y lo lee', '放り込めば読む', 'Déposez, il lit'],
      d: ['사진, PDF, 엑셀. 그냥 던지세요. 읽고 나면 저장 안 해요.', 'Photos, PDFs, spreadsheets. Just drop them in. Nothing gets kept.', 'Fotos, PDF, hojas de cálculo. Suéltalos. No se guarda nada.', '写真もPDFもExcelも、放り込むだけ。読んだら保存しません。', 'Photos, PDF, tableurs. Déposez-les. Rien n’est conservé.'],
      items: [
        { t: ['사진 속 글자·숫자 읽기', 'Reading text in photos', 'Leer texto en fotos', '写真の文字や数字を読む', 'Lire le texte des photos'], b: '' },
        { t: ['PDF 답에 쪽수 달기', 'PDF answers with page numbers', 'Respuestas de PDF con número de página', 'PDFの答えにページ番号', 'Réponses PDF avec n° de page'], b: '' },
        { t: ['엑셀·워드·파워포인트 읽기', 'Reading Excel, Word, PowerPoint', 'Leer Excel, Word, PowerPoint', 'Excel・Word・PowerPointを読む', 'Lire Excel, Word, PowerPoint'], b: '' },
        { t: ['내 CSV 표로 계산', 'Calculating from your CSV', 'Calcular con tu CSV', '自分のCSVで計算', 'Calculer avec votre CSV'], b: '' },
        { t: ['고른 폴더의 파일 고치기', 'Editing files in a folder you pick', 'Editar archivos de una carpeta elegida', '選んだフォルダのファイルを直す', 'Modifier les fichiers d’un dossier choisi'], b: '' }
      ],
      ex: {
        q: ['(계약서.pdf) 해지하려면 며칠 전에 알려야 해?', '(lease.pdf) How much notice do I need to give?', '(contrato.pdf) ¿Con cuántos días de aviso puedo rescindir?', '(契約書.pdf) 解約は何日前に知らせればいい？', '(bail.pdf) Quel préavis faut-il donner ?'],
        a: ['끝내는 날 30일 전까지 글로 알려야 해요 (p.4). 미리 알리지 않으면 한 달 치를 더 내야 해요 (p.5).', 'You need to give written notice 30 days before the end date (p.4). Without it, one extra month is charged (p.5).', 'Debes avisar por escrito 30 días antes de la fecha final (p.4). Si no, se cobra un mes más (p.5).', '終了日の30日前までに書面で知らせる必要があります (p.4)。知らせないと1か月分を追加で払います (p.5)。', 'Un préavis écrit de 30 jours avant la fin est requis (p.4). Sinon, un mois de plus est dû (p.5).'],
        src: ['계약서.pdf · 4쪽, 5쪽', 'lease.pdf · pages 4, 5', 'contrato.pdf · págs. 4, 5', '契約書.pdf · 4、5ページ', 'bail.pdf · pages 4, 5']
      }
    },
    {
      id: 'make',
      t: ['말하면 만들어요', 'Say it, it makes it', 'Dilo y lo crea', '言えば作る', 'Dites-le, il le fait'],
      d: ['그림, 엑셀, 게임 BGM까지. 말만 하면 나와요.', 'Images, spreadsheets, even game music. Just say the word.', 'Imágenes, hojas de cálculo, hasta música de juego. Solo pídelo.', '絵もExcelもゲームBGMも。言えば出てきます。', 'Images, tableurs, même de la musique de jeu. Il suffit de demander.'],
      items: [
        { t: ['그림 그리기 (하루 5장)', 'Drawing images (5 a day)', 'Dibujar imágenes (5 al día)', '画像を描く（1日5枚）', 'Dessiner des images (5 par jour)'], b: 'login' },
        { t: ['엑셀·워드·슬라이드 파일 받기', 'Downloading Excel, Word, slide files', 'Descargar Excel, Word y diapositivas', 'Excel・Word・スライドを受け取る', 'Télécharger Excel, Word, diapos'], b: '' },
        { t: ['8비트 BGM과 효과음', '8-bit music and sound effects', 'Música y efectos de 8 bits', '8ビットBGMと効果音', 'Musique et effets 8 bits'], b: '' },
        { t: ['문서·코드 파일 카드', 'Document and code file cards', 'Tarjetas de documentos y código', '文書・コードのファイルカード', 'Cartes de documents et code'], b: '' }
      ],
      ex: {
        q: ['이번 달 가계부 엑셀로 만들어 줘', 'Make this month’s budget as an Excel file', 'Haz el presupuesto de este mes en Excel', '今月の家計簿をExcelで作って', 'Fais le budget du mois en Excel'],
        a: ['가계부.xlsx를 만들었어요. 날짜·항목·금액 칸이 있고, 합계 줄은 =SUM 수식이라 칸을 고치면 바로 다시 계산돼요.', 'I made budget.xlsx with date, item and amount columns. The total row is a =SUM formula, so it recalculates as you edit.', 'Hice presupuesto.xlsx con fecha, concepto e importe. La fila del total usa =SUM y se recalcula al editar.', '家計簿.xlsxを作りました。日付・項目・金額の列があり、合計行は=SUMの数式なので直すとすぐ再計算されます。', 'J’ai créé budget.xlsx avec date, poste et montant. La ligne total est une formule =SUM qui se recalcule.'],
        src: ['파일 카드 · 가계부.xlsx', 'File card · budget.xlsx', 'Tarjeta · presupuesto.xlsx', 'ファイルカード · 家計簿.xlsx', 'Fichier · budget.xlsx']
      }
    },
    {
      id: 'memory',
      t: ['나를 기억해요', 'Remembers you', 'Te recuerda', 'あなたを覚える', 'Se souvient de vous'],
      d: ['한 번 말하면 기억해요. 지우는 건 언제든.', 'Tell it once and it remembers. Erase it anytime.', 'Díselo una vez y lo recuerda. Bórralo cuando quieras.', '一度言えば覚えます。消すのはいつでも。', 'Dites-le une fois, il s’en souvient. Effaçable à tout moment.'],
      items: [
        { t: ['기억 (보고·고치고·지우기)', 'Memory you can view and edit', 'Memoria que puedes ver y editar', '見て直せるメモリー', 'Mémoire visible et modifiable'], b: 'login' },
        { t: ['지침과 자료를 모은 프로젝트', 'Projects with instructions and notes', 'Proyectos con instrucciones y notas', '指示と資料をまとめたプロジェクト', 'Projets avec consignes et notes'], b: 'login' },
        { t: ['답하는 방식을 정하는 스킬', 'Skills that set how it answers', 'Habilidades que fijan cómo responde', '答え方を決めるスキル', 'Compétences qui fixent le style'], b: '' },
        { t: ['목표를 단계로 나누기', 'Goals split into steps', 'Metas divididas en pasos', '目標をステップに分ける', 'Objectifs découpés en étapes'], b: 'login' }
      ],
      ex: {
        q: ['주말에 뭐 하고 놀까?', 'What should I do this weekend?', '¿Qué hago este fin de semana?', '週末なにして遊ぼう？', 'Que faire ce week-end ?'],
        a: ['등산을 좋아한다고 하셨죠. 토요일 오전엔 가까운 산에 다녀오고, 일요일엔 친구들과 보드게임을 해 보면 어때요?', 'You said you enjoy hiking. How about a short hike on Saturday morning and a board game with friends on Sunday?', 'Dijiste que te gusta el senderismo. ¿Una ruta corta el sábado por la mañana y un juego de mesa con amigos el domingo?', '山歩きが好きだと言っていましたね。土曜の午前は近くの山へ、日曜は友だちとボードゲームはどうですか？', 'Vous aimez la randonnée. Une petite balade samedi matin, et un jeu de société entre amis dimanche ?'],
        src: ['내 기억 · 등산', 'My memory · hiking', 'Mi memoria · senderismo', 'メモリー · 山歩き', 'Ma mémoire · randonnée']
      }
    },
    {
      id: 'doit',
      t: ['대신 해 줘요', 'Does it for you', 'Lo hace por ti', '代わりにやる', 'Il s’en charge'],
      d: ['PR 열기, 사이트 클릭은 맡기세요. 중요한 순간엔 꼭 물어봐요.', 'Hand off PRs and website clicks. It always checks with you before anything big.', 'Delega los PR y los clics en webs. Siempre te pregunta antes de algo importante.', 'PRもサイト操作もお任せ。大事な場面では必ず確認します。', 'Confiez-lui PR et clics. Il vous demande toujours avant l’important.'],
      items: [
        { t: ['GitHub PR 열기·합치기', 'Opening and merging GitHub PRs', 'Abrir y fusionar PR de GitHub', 'GitHubのPRを開く・マージ', 'Ouvrir et fusionner des PR GitHub'], b: 'login' },
        { t: ['크롬 확장 「Taloric 손」', 'Chrome extension "Taloric Hand"', 'Extensión de Chrome «Taloric Hand»', 'Chrome拡張「Taloricの手」', 'Extension Chrome « Taloric Hand »'], b: '' },
        { t: ['설치 없는 서버 브라우저', 'Server browser, nothing to install', 'Navegador en servidor, sin instalar', 'インストール不要のサーバーブラウザ', 'Navigateur serveur, sans installation'], b: 'login' },
        { t: ['오래 걸리는 일 맡겨 두기', 'Handing off long jobs', 'Delegar tareas largas', '時間のかかる作業を任せる', 'Confier les longues tâches'], b: '' },
        { t: ['코드를 실제로 돌려 확인', 'Running code to check it', 'Ejecutar código para comprobarlo', 'コードを実際に動かして確認', 'Exécuter le code pour vérifier'], b: 'login' }
      ],
      ex: {
        q: ['내 저장소 README 오타 고쳐서 PR 열어 줘', 'Fix the typos in my repo README and open a PR', 'Corrige las erratas del README y abre un PR', 'リポジトリのREADMEの誤字を直してPRを開いて', 'Corrige les fautes du README et ouvre une PR'],
        a: ['오타 3군데를 고친 변경을 준비했어요. 확인 카드에서 「PR 열기」를 누르면 그때 열어요.', 'I prepared a change fixing 3 typos. It opens the PR only when you press "Open PR" on the confirm card.', 'Preparé un cambio con 3 erratas corregidas. El PR se abre solo cuando pulses «Abrir PR» en la tarjeta.', '誤字3か所を直した変更を用意しました。確認カードで「PRを開く」を押したときに開きます。', 'J’ai préparé 3 corrections. La PR s’ouvre seulement quand vous appuyez sur « Ouvrir la PR ».'],
        src: ['확인 카드 · PR 열기', 'Confirm card · Open PR', 'Tarjeta · Abrir PR', '確認カード · PRを開く', 'Carte · Ouvrir la PR']
      }
    },
    {
      id: 'watch',
      t: ['대신 지켜봐요', 'Keeps watch for you', 'Vigila por ti', '代わりに見張る', 'Il surveille pour vous'],
      d: ['새로고침은 그만. 바뀌면 알려 줘요.', 'Stop hitting refresh. It tells you when something changes.', 'Deja de recargar. Te avisa cuando algo cambia.', '更新ボタン連打は卒業。変わったら知らせます。', 'Arrêtez de rafraîchir. Il vous prévient quand ça change.'],
      items: [
        { t: ['페이지 바뀜·다운 감시', 'Page change and downtime watch', 'Vigilar cambios y caídas', 'ページの変化・ダウン監視', 'Surveiller changements et pannes'], b: 'login' },
        { t: ['Steam 세일·GitHub 릴리스', 'Steam sales and GitHub releases', 'Rebajas de Steam y versiones de GitHub', 'Steamセール・GitHubリリース', 'Soldes Steam et versions GitHub'], b: 'login' },
        { t: ['정해 둔 시간에 프롬프트 실행 (예약)', 'Prompts that run on a schedule', 'Preguntas programadas a una hora fija', '決めた時間にプロンプトを実行（予約）', 'Questions planifiées à heure fixe'], b: 'login' },
        { t: ['앱을 닫아도 오는 알림', 'Alerts even with the app closed', 'Avisos con la app cerrada', 'アプリを閉じても届く通知', 'Alertes même app fermée'], b: 'login' },
        { t: ['사이트 소식 받기', 'Site news', 'Novedades del sitio', 'サイトのお知らせ', 'Nouvelles du site'], b: 'login' }
      ],
      ex: {
        q: ['스팀 찜한 게임이 세일하면 알려 줘', 'Tell me when a game on my Steam wishlist goes on sale', 'Avísame cuando un juego de mi lista de deseos de Steam esté de rebaja', 'Steamのウィッシュリストのゲームがセールになったら教えて', 'Préviens-moi quand un jeu de ma liste de souhaits Steam est en soldes'],
        a: ['지켜보기를 걸어 둘게요. 찜한 게임이 세일을 시작하거나 할인이 더 커지면 알림함과 잠금화면으로 알려 드려요.', 'I’ll set up a watch. When a wishlisted game goes on sale or the discount gets bigger, you’ll get it in your inbox and on your lock screen.', 'Dejo una vigilancia. Cuando un juego deseado entre en rebaja o el descuento aumente, te llegará al buzón y a la pantalla de bloqueo.', '見張りを設定します。ウィッシュリストのゲームがセールになるか割引が大きくなったら、通知ボックスとロック画面でお知らせします。', 'Je crée une surveillance. Quand un jeu souhaité passe en soldes ou que la remise augmente, l’alerte arrive dans la boîte et sur l’écran verrouillé.'],
        src: ['지켜보기 · Steam 세일', 'Watch · Steam sale', 'Vigilancia · rebaja Steam', '見張り · Steamセール', 'Surveillance · soldes Steam']
      }
    },
    {
      id: 'connect',
      t: ['쓰던 앱 그대로', 'Your apps, as they are', 'Tus apps, tal cual', 'いつものアプリで', 'Vos apps, telles quelles'],
      d: ['Google, Notion, Slack 속 내 자료를 읽어요. 허락한 만큼만.', 'Reads your stuff in Google, Notion and Slack. Only as far as you allow.', 'Lee tus cosas en Google, Notion y Slack. Solo hasta donde permitas.', 'Google、Notion、Slackの自分の資料を読みます。許した分だけ。', 'Il lit vos données Google, Notion et Slack. Seulement ce que vous autorisez.'],
      items: [
        { t: ['Google Drive·Docs·Sheets·캘린더', 'Google Drive, Docs, Sheets, Calendar', 'Google Drive, Docs, Sheets, Calendar', 'Google Drive・Docs・Sheets・カレンダー', 'Google Drive, Docs, Sheets, Agenda'], b: 'login' },
        { t: ['Notion·Dropbox·Slack·Todoist', 'Notion, Dropbox, Slack, Todoist', 'Notion, Dropbox, Slack, Todoist', 'Notion・Dropbox・Slack・Todoist', 'Notion, Dropbox, Slack, Todoist'], b: 'login' },
        { t: ['Steam·YouTube·Spotify·Discord', 'Steam, YouTube, Spotify, Discord', 'Steam, YouTube, Spotify, Discord', 'Steam・YouTube・Spotify・Discord', 'Steam, YouTube, Spotify, Discord'], b: 'login' },
        { t: ['Hugging Face·Kaggle·Cloudflare', 'Hugging Face, Kaggle, Cloudflare', 'Hugging Face, Kaggle, Cloudflare', 'Hugging Face・Kaggle・Cloudflare', 'Hugging Face, Kaggle, Cloudflare'], b: 'login' },
        { t: ['날씨·환율·시세 (연결 없이)', 'Weather and exchange rates, no setup', 'Clima y tipos de cambio, sin conectar', '天気・為替・相場（連携不要）', 'Météo et taux de change, sans compte'], b: '' }
      ],
      ex: {
        q: ['오늘 할 일에 "장보기" 넣어 줘', 'Add "grocery run" to today’s to-dos', 'Añade «hacer la compra» a las tareas de hoy', '今日のやることに「買い出し」を入れて', 'Ajoute « courses » aux tâches du jour'],
        a: ['Todoist의 오늘 목록에 넣을게요. 카드에서 「추가」를 누르면 들어가고, 되돌리기도 돼요.', 'I’ll add it to today in Todoist. It goes in when you press "Add" on the card, and you can undo it.', 'Lo añado a hoy en Todoist. Entra al pulsar «Añadir» en la tarjeta y se puede deshacer.', 'Todoistの今日のリストに入れます。カードで「追加」を押すと入り、取り消しもできます。', 'Je l’ajoute à aujourd’hui dans Todoist, après « Ajouter » sur la carte. Annulable.'],
        src: ['Todoist · 오늘', 'Todoist · Today', 'Todoist · Hoy', 'Todoist · 今日', 'Todoist · Aujourd’hui']
      }
    },
    {
      id: 'meeting',
      t: ['AI 회의', 'AI meeting', 'Reunión de IA', 'AI会議', 'Réunion d’IA'],
      d: ['AI 여럿한테 한 번에 묻고, 아이디어만 쏙.', 'Ask several AIs at once and keep only the good ideas.', 'Pregunta a varias IA a la vez y quédate con las ideas.', '複数のAIに一度に聞いて、アイデアだけいただき。', 'Interrogez plusieurs IA d’un coup, gardez les idées.'],
      items: [
        { t: ['여러 AI에게 동시에 묻기', 'Asking several AIs at once', 'Preguntar a varias IA a la vez', '複数のAIに同時に質問', 'Interroger plusieurs IA à la fois'], b: 'login' },
        { t: ['눈에 띄는 아이디어 표시', 'Standout ideas highlighted', 'Ideas destacadas marcadas', '目立つアイデアに印', 'Idées marquantes signalées'], b: 'login' }
      ],
      ex: {
        q: ['우리 게임 새 모드 아이디어 모아 줘', 'Gather ideas for a new mode in our game', 'Reúne ideas para un modo nuevo de nuestro juego', 'うちのゲームの新モードのアイデアを集めて', 'Rassemble des idées de nouveau mode pour notre jeu'],
        a: ['AI 넷이 낸 아이디어 21개를 묶었어요. ★ 표시는 한 AI만 낸 독특한 아이디어예요.', 'I grouped 21 ideas from four AIs. The ★ marks ideas only one AI came up with.', 'Agrupé 21 ideas de cuatro IA. La ★ marca las que propuso una sola IA.', '4つのAIのアイデア21個をまとめました。★は1つのAIだけが出した独特なアイデアです。', 'J’ai regroupé 21 idées de quatre IA. ★ marque celles qu’une seule IA a eues.'],
        src: ['AI 회의 · 4자리', 'AI meeting · 4 seats', 'Reunión · 4 asientos', 'AI会議 · 4席', 'Réunion · 4 sièges']
      }
    },
    {
      id: 'games',
      t: ['게임할 때도 옆에', 'Right there when you play', 'A tu lado cuando juegas', 'ゲーム中もそばに', 'À vos côtés en jeu'],
      d: ['공략도 알고, 내 판도 봐요. 옆자리 코치처럼.', 'Knows the guides and watches your matches, like a coach in the next seat.', 'Conoce las guías y mira tus partidas, como un entrenador a tu lado.', '攻略も知ってて、自分の試合も見てくれる。隣の席のコーチ。', 'Il connaît les guides et suit vos parties, comme un coach à côté.'],
      items: [
        { t: ['게임 동반 AI', 'Game companion AI', 'IA acompañante de juego', 'ゲーム同伴AI', 'IA compagnon de jeu'], b: 'login' },
        { t: ['Stickseum 내 기록 코치', 'Stickseum record coach', 'Entrenador de récords de Stickseum', 'Stickseumの記録コーチ', 'Coach de stats Stickseum'], b: 'login' },
        { t: ['내 순위 (상위 몇 %)', 'Your rank (top X%)', 'Tu posición (top X %)', '自分の順位（上位何%）', 'Votre rang (top X %)'], b: 'login' },
        { t: ['FF777 코인·오늘 할 일', 'FF777 coins and daily tasks', 'Monedas FF777 y tareas del día', 'FF777コイン・今日やること', 'Pièces FF777 et tâches du jour'], b: 'login' }
      ],
      ex: {
        q: ['요즘 내 Stickseum 판 어때?', 'How are my recent Stickseum matches?', '¿Qué tal mis últimas partidas de Stickseum?', '最近のStickseumの試合どう？', 'Comment vont mes parties Stickseum ?'],
        a: ['최근 20판 승률이 올랐어요. 다만 막판 30초에 낙사가 잦아서, 끝날 때쯤엔 가운데에 머무는 걸 권해요.', 'Your win rate is up over the last 20 matches. You fall off a lot in the final 30 seconds, so try staying central near the end.', 'Tu porcentaje de victorias subió en las últimas 20. Caes mucho en los 30 s finales: quédate en el centro al final.', '直近20試合で勝率が上がりました。ただ最後の30秒の落下が多いので、終盤は中央にいるのがおすすめです。', 'Votre taux de victoire monte sur 20 parties. Vous tombez souvent dans les 30 dernières secondes : restez au centre.'],
        src: ['내 기록 · Stickseum', 'My records · Stickseum', 'Mis registros · Stickseum', '自分の記録 · Stickseum', 'Mes stats · Stickseum']
      }
    },
    {
      id: 'dev',
      t: ['개발자라면', 'For developers', 'Para desarrolladores', '開発者なら', 'Pour les développeurs'],
      d: ['API 키 하나면 내 앱에 붙어요. Claude, ChatGPT에도요.', 'One API key and it’s in your app. In Claude and ChatGPT too.', 'Una clave API y ya está en tu app. También en Claude y ChatGPT.', 'APIキーひとつで自分のアプリに。Claude・ChatGPTにも。', 'Une clé API et il est dans votre app. Dans Claude et ChatGPT aussi.'],
      items: [
        { t: ['API 키', 'API keys', 'Claves API', 'APIキー', 'Clés API'], b: 'login' },
        { t: ['Claude·ChatGPT용 MCP 커넥터', 'MCP connector for Claude and ChatGPT', 'Conector MCP para Claude y ChatGPT', 'Claude・ChatGPT用MCPコネクタ', 'Connecteur MCP pour Claude et ChatGPT'], b: 'login' },
        { t: ['내 MCP 서버 붙이기', 'Adding your own MCP server', 'Añadir tu propio servidor MCP', '自分のMCPサーバーをつなぐ', 'Ajouter votre serveur MCP'], b: 'login' },
        { t: ['근거 달린 코드 리뷰', 'Code review with reasons', 'Revisión de código razonada', '根拠つきコードレビュー', 'Revue de code argumentée'], b: '' }
      ],
      ex: {
        q: ['curl로 Taloric 부르는 법 알려 줘', 'How do I call Taloric with curl?', '¿Cómo llamo a Taloric con curl?', 'curlでTaloricを呼ぶ方法は？', 'Comment appeler Taloric avec curl ?'],
        a: ['설정 > 계정 > API 키에서 키를 만든 뒤 POST /v1/ask 로 질문을 보내면 답과 출처가 JSON으로 와요.', 'Make a key in Settings > Account > API keys, then POST your question to /v1/ask and get the answer and sources as JSON.', 'Crea una clave en Ajustes > Cuenta > Claves API y envía POST a /v1/ask: recibes respuesta y fuentes en JSON.', '設定 > アカウント > APIキーで作り、POST /v1/ask で質問すると答えと出典がJSONで返ります。', 'Créez une clé dans Réglages > Compte > Clés API, puis POST sur /v1/ask : réponse et sources en JSON.'],
        src: ['사용 안내 · API 키', 'Help · API keys', 'Ayuda · Claves API', 'ヘルプ · APIキー', 'Aide · Clés API']
      }
    }
  ],

  everywhere: [
    ['한국어·English·Español·日本語·Français', 'Korean, English, Spanish, Japanese, French', 'Coreano, inglés, español, japonés, francés', '韓国語・英語・スペイン語・日本語・フランス語', 'Coréen, anglais, espagnol, japonais, français'],
    ['폰 홈 화면에 앱처럼 설치', 'Install on your phone like an app', 'Instálalo en el móvil como una app', 'スマホのホーム画面にアプリのように追加', 'S’installe sur le téléphone comme une app'],
    ['마이크로 말해서 묻기', 'Ask by speaking into the mic', 'Pregunta hablando al micrófono', 'マイクで話して質問', 'Posez vos questions au micro'],
    ['말투 7가지와 모델 Metis·Fledge', '7 personas and Metis or Fledge models', '7 estilos y modelos Metis o Fledge', '7つの話し方とMetis・Fledgeモデル', '7 personnalités, modèles Metis ou Fledge'],
    ['같이 쓰는 방과 대화 공유 링크', 'Shared rooms and chat share links', 'Salas compartidas y enlaces para compartir', '共同ルームと会話の共有リンク', 'Salons partagés et liens de partage'],
    ['다른 기기에서 대화 이어 보기', 'Continue chats on another device', 'Sigue tus chats en otro dispositivo', '別の端末で会話を続ける', 'Reprenez vos chats sur un autre appareil']
  ]
};
