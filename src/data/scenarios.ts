import { SimulationScenario, StudentProfile } from '../types/simulation';

export const CLASSROOM_STUDENTS: StudentProfile[] = [
  // שורה 1 — שורה ראשונה (z = -2.2m)
  { id: 'yosef', name: 'יוסף', row: 1, seatIndex: 0, x: -2.45, z: -2.2, hairColor: 0x2b1d14, shirtTone: 0xf8f9fa },
  { id: 'mendel', name: 'מנדל', row: 1, seatIndex: 1, x: -1.15, z: -2.2, hairColor: 0x1c1410, shirtTone: 0xffffff },
  { id: 'avi', name: 'אבי', row: 1, seatIndex: 2, x: 1.15, z: -2.2, hairColor: 0x3b2818, shirtTone: 0xf6f7f9 },
  { id: 'shmuel', name: 'שמואל', row: 1, seatIndex: 3, x: 2.45, z: -2.2, hairColor: 0x241710, shirtTone: 0xffffff },

  // שורה 2 — שורה אמצעית (z = 0.0m)
  { id: 'dovid', name: 'דוד', row: 2, seatIndex: 0, x: -2.45, z: 0.0, hairColor: 0x3a261a, shirtTone: 0xffffff },
  { id: 'yanky', name: 'יענקי', row: 2, seatIndex: 1, x: -1.15, z: 0.0, hairColor: 0x1a120d, shirtTone: 0xf7f8fa },
  { id: 'chaim', name: 'חיים', row: 2, seatIndex: 2, x: 1.15, z: 0.0, hairColor: 0x452d1d, shirtTone: 0xffffff },
  { id: 'moshe', name: 'משה', row: 2, seatIndex: 3, x: 2.45, z: 0.0, hairColor: 0x231710, shirtTone: 0xf8f9fa },

  // שורה 3 — שורה אחורית (z = +2.2m)
  { id: 'sruli', name: 'שרולי', row: 3, seatIndex: 0, x: -2.45, z: 2.2, hairColor: 0x2e1f15, shirtTone: 0xffffff },
  { id: 'eli', name: 'אלי', row: 3, seatIndex: 1, x: -1.15, z: 2.2, hairColor: 0x1e140e, shirtTone: 0xf5f6f8 },
  { id: 'naftali', name: 'נפתלי', row: 3, seatIndex: 2, x: 1.15, z: 2.2, hairColor: 0x3c2718, shirtTone: 0xffffff },
  { id: 'pinchas', name: 'פנחס', row: 3, seatIndex: 3, x: 2.45, z: 2.2, hairColor: 0x241912, shirtTone: 0xf9fafb },
];

export const SIMULATION_SCENARIOS: SimulationScenario[] = [
  {
    id: 'backrow-whispering',
    title: 'לחשושים בשורה האחורית באמצע רש״י',
    subject: 'חומש ורש״י · כיתה ה׳',
    summary:
      'בזמן שהמלמד מסביר פירוש רש״י מהסטנדר הקדמי, שרולי ואלי בשורה האחורית מתקרבים זה לזה, מתלחששים וצוחקים, ומושכים גם את נפתלי מהשיעור.',
    promptHint:
      'נסה להתקרב למסך (להתקדם במעבר לכיוון השורה האחורית) תוך שמירה על טון רגוע ויציב, והחזר את עיניהם אל הפסוק מבלי להלבין את פניהם ברבים.',
    recommendedProximityFeet: 1.8,
    initialCalm: 52,
    thumbnailUrl: '/src/assets/images/scenario_backrow_whispering_1796914748051.jpg',
    focusStudentIds: ['sruli', 'eli', 'naftali'],
    ambientWhisperRow: 3,
    initialReactions: {
      yosef: 'attentive',
      mendel: 'attentive',
      avi: 'attentive',
      shmuel: 'attentive',
      dovid: 'attentive',
      yanky: 'fidgeting',
      chaim: 'attentive',
      moshe: 'attentive',
      sruli: 'whispering',
      eli: 'whispering',
      naftali: 'chatting',
      pinchas: 'attentive',
    },
    openingLines: [
      {
        studentId: 'sruli',
        name: 'שרולי',
        row: 3,
        line: 'אלי, תראה מה ציירתי בשוליים של המחברת...',
        spokenLine: 'אֵלִי, תִּרְאֶה מָה צִיַּרְתִּי בַּשּׁוּלַיִם שֶׁל הַמַּחְבֶּרֶת.',
      },
      {
        studentId: 'eli',
        name: 'אלי',
        row: 3,
        line: 'שקט רגע, הרבי מסתכל עלינו?',
        spokenLine: 'שֶׁקֶט רֶגַע, הָרַבִּי מִסְתַּכֵּל עָלֵינוּ?',
      },
    ],
  },
  {
    id: 'pencil-tapping',
    title: 'תיפוף מתמשך בעיפרון על השולחן',
    subject: 'משניות · כיתה ה׳',
    summary:
      'יענקי בשורה האמצעית מתופף בחוזקה בעיפרון על שולחן העץ, מסיח את דעתו של דוד שלידו וקוטע את הריכוז של השורה הראשונה.',
    promptHint:
      'התקדם בנחת לכיוון שורה 2, שמור על יציבה פתוחה ולא ממהרת, צור קשר עין עדין והזמן את יענקי בחזרה לקריאה בכבוד.',
    recommendedProximityFeet: 2.8,
    initialCalm: 58,
    thumbnailUrl: '/src/assets/images/scenario_pencil_disruption_1796914748267.jpg',
    focusStudentIds: ['yanky', 'dovid'],
    ambientWhisperRow: 2,
    initialReactions: {
      yosef: 'attentive',
      mendel: 'fidgeting',
      avi: 'attentive',
      shmuel: 'attentive',
      dovid: 'fidgeting',
      yanky: 'tapping',
      chaim: 'attentive',
      moshe: 'attentive',
      sruli: 'attentive',
      eli: 'attentive',
      naftali: 'attentive',
      pinchas: 'whispering',
    },
    openingLines: [
      {
        studentId: 'yanky',
        name: 'יענקי',
        row: 2,
        line: 'רגע, באיזה עמוד אנחנו בכלל? לא שמתי לב...',
        spokenLine: 'רֶגַע, בְּאֵיזֶה עַמּוּד אֲנַחְנוּ בִּכְלָל? לֹא שַׂמְתִּי לֵב.',
      },
      {
        studentId: 'dovid',
        name: 'דוד',
        row: 2,
        line: 'הרבי, יענקי כל הזמן דופק עם העיפרון על השולחן ואני לא מצליח לשמוע.',
        spokenLine: 'הָרַבִּי, יַעֲנְקִי כָּל הַזְּמַן דּוֹפֵק עִם הָעִפָּרוֹן עַל הַשֻּׁלְחָן וַאֲנִי לֹא מַצְלִיחַ לִשְׁמֹעַ.',
      },
    ],
  },
  {
    id: 'chavrusa-dispute',
    title: 'קריאות ביניים וויכוח בין חברותות',
    subject: 'הכנה לגמרא · כיתה ה׳',
    summary:
      'חיים ומשה בשורה השנייה מתחילים להתווכח בקול רם מי זכאי לענות על הקושיה, מתפרצים זה לדברי זה ומעוררים רעש גם בשורה האחורית.',
    promptHint:
      'שמור על כתפיים רפויות והבעת פנים שלווה. שבח את ההתלהבות שלהם מהלימוד ובו בזמן הצב גבול ברור של דרך ארץ והצבעה מסודרת.',
    recommendedProximityFeet: 3.1,
    initialCalm: 44,
    thumbnailUrl: '/src/assets/images/classroom_preview_backdrop_1796914747225.jpg',
    focusStudentIds: ['chaim', 'moshe', 'pinchas'],
    ambientWhisperRow: 2,
    initialReactions: {
      yosef: 'attentive',
      mendel: 'attentive',
      avi: 'fidgeting',
      shmuel: 'raising_hand',
      dovid: 'attentive',
      yanky: 'fidgeting',
      chaim: 'chatting',
      moshe: 'defensive',
      sruli: 'whispering',
      eli: 'chatting',
      naftali: 'attentive',
      pinchas: 'chatting',
    },
    openingLines: [
      {
        studentId: 'moshe',
        name: 'משה',
        row: 2,
        line: 'לא נכון חיים, קראת לא טוב! אני הצבעתי קודם!',
        spokenLine: 'לֹא נָכוֹן חַיִּים, קָרָאתָ לֹא טוֹב! אֲנִי הִצְבַּעְתִּי קוֹדֶם!',
      },
      {
        studentId: 'chaim',
        name: 'חיים',
        row: 2,
        line: 'מה פתאום! הרבי, הוא כל הזמן קוטע אותי באמצע!',
        spokenLine: 'מָה פִּתְאוֹם! הָרַבִּי, הוּא כָּל הַזְּמַן קוֹטֵעַ אוֹתִי בָּאֶמְצַע!',
      },
    ],
  },
  {
    id: 'backrow-note-passing',
    title: 'העברת פתקים בפינה האחורית',
    subject: 'הלכה ומוסר · כיתה ה׳',
    summary:
      'פנחס נשען אחורה במושב הפינתי ומחליק פתק מקופל מעבר למעבר לכיוון נפתלי, בזמן שאלי מסתכל עליהם במקום לעקוב בספר.',
    promptHint:
      'צעד ברוגע ממושבך הקדמי (5 רגל) אל סוף הכיתה (התקרב למסך). השתמש בנוכחות קרובה ובסמכות שקטה במקום לצעוק מקדמת הכיתה.',
    recommendedProximityFeet: 1.4,
    initialCalm: 48,
    thumbnailUrl: '/src/assets/images/scenario_backrow_whispering_1796914748051.jpg',
    focusStudentIds: ['pinchas', 'naftali', 'eli'],
    ambientWhisperRow: 3,
    initialReactions: {
      yosef: 'attentive',
      mendel: 'attentive',
      avi: 'attentive',
      shmuel: 'attentive',
      dovid: 'attentive',
      yanky: 'attentive',
      chaim: 'fidgeting',
      moshe: 'attentive',
      sruli: 'whispering',
      eli: 'chatting',
      naftali: 'passing_note',
      pinchas: 'passing_note',
    },
    openingLines: [
      {
        studentId: 'pinchas',
        name: 'פנחס',
        row: 3,
        line: 'מהר, קח את הפתק לפני שהרבי מסתובב.',
        spokenLine: 'מַהֵר, קַח אֶת הַפֶּתֶק לִפְנֵי שֶׁהָרַבִּי מִסְתּוֹבֵב.',
      },
      {
        studentId: 'naftali',
        name: 'נפתלי',
        row: 3,
        line: 'תכניס את זה מהר מתחת לספר!',
        spokenLine: 'תַּכְנִיס אֶת זֶה מַהֵר מִתַּחַת לַסֵּפֶר!',
      },
    ],
  },
];
