import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

function sanitizeHebrewForSpeech(raw: string): string {
  return raw
    .replace(/\*[^*]*\*/g, "")
    .replace(/ש{3,}/g, "שֶׁקֶט")
    .replace(/פס+ט+/g, "תִּשְׁמַע")
    .replace(/[—–]/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

interface EvaluateRequestBody {
  scenarioTitle: string;
  scenarioSubject: string;
  scenarioSummary: string;
  focusStudentIds: string[];
  students: Array<{ id: string; name: string; row: 1 | 2 | 3 }>;
  teacherMessage: string;
  proximityFeet: number;
  currentCalmScore: number;
  imageBase64?: string;
  imageFramesBase64?: string[];
  audioBase64?: string;
  audioMimeType?: string;
  turnHistory?: Array<{
    teacherText: string;
    disciplineQuality: string;
    calmScore: number;
  }>;
}

const VALID_ACTIONS = [
  "attentive",
  "calming",
  "whispering",
  "tapping",
  "chatting",
  "passing_note",
  "raising_hand",
  "defensive",
  "fidgeting",
] as const;

const textModelCooldownUntil: Record<string, number> = {
  "gemini-4-hydrogen": 0,
  "gemini-3.5-flash-lite": 0,
};

function parseRetryCooldownMs(errText: string): number {
  if (/PerDay|Daily/i.test(errText)) {
    return 30 * 60 * 1000;
  }
  const secMatch = errText.match(/retry(?:\s+in|Delay["']?\s*:\s*["']?)\s*(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch) {
    const secs = Number(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(90000, Math.max(15000, Math.ceil((secs + 2) * 1000)));
    }
  }
  return 60000;
}

function markModelRateLimited(model: string, errText: string): void {
  textModelCooldownUntil[model] = Date.now() + parseRetryCooldownMs(errText);
}

function isModelOnCooldown(model: string): boolean {
  return Date.now() < (textModelCooldownUntil[model] || 0);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "18mb" }));

  app.post("/api/coach/evaluate", async (req, res) => {
    try {
      const body = req.body as EvaluateRequestBody;
      const {
        scenarioTitle,
        scenarioSubject,
        scenarioSummary,
        focusStudentIds,
        students,
        teacherMessage,
        proximityFeet,
        currentCalmScore,
        imageBase64,
        imageFramesBase64,
        audioBase64,
        audioMimeType,
        turnHistory = [],
      } = body;

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: "מפתח ה-API אינו מוגדר בשרת. יש להגדיר אותו בהגדרות הסודות.",
        });
        return;
      }

      const proximityLabel =
        proximityFeet >= 4.0
          ? "סטנדר קדמי / מושב המלמד (כ-5 רגל מהכיתה)"
          : proximityFeet >= 2.4
            ? "מרכז המעבר ליד שורה 2"
            : "סוף הכיתה ליד שורה 3 (קרבה מיידית)";

      const historySummary =
        turnHistory.length > 0
          ? turnHistory
              .slice(-4)
              .map(
                (t, i) =>
                  `פנייה ${i + 1}: המלמד אמר "${t.teacherText}" -> תוצאה: ${t.disciplineQuality} (רוגע כיתתי ${t.calmScore}/100)`
              )
              .join("\n")
          : "טרם בוצעו פניות קודמות בתרחיש זה.";

      const studentDirectory = students
        .map((s) => `${s.id} (${s.name}, שורה ${s.row})`)
        .join(", ");

      const systemInstruction = `אתה מנטור פדגוגי בכיר לחינוך חרדי (תלמוד תורה / חדר) ומנוע סימולציה לכיתה ה׳ בנים (גילאי 10–11).
כל הטקסט שאתה מחזיר למשתמש (סיכום תגובת הכיתה, המשוב החיובי, כל 4 קטגוריות האימון, הצעד הבא, ושורות הדיאלוג והרגש של התלמידים) חייב להיות בעברית טבעית, חמה, מכבדת ואותנטית לעולם התלמוד תורה!
השדות הטכניים היחידים שנשארים באנגלית הם ערכי ה-enum המוגדרים: disciplineQuality (excellent / effective / mixed / poor), studentId, ו-action (${VALID_ACTIONS.join(", ")}).

כללי ריאליזם חינוכי:
1. תלמידי כיתה ה׳ בתלמוד תורה מגיבים היטב ל:
   - סמכות רגועה ומכבדת (דרך ארץ, העמדת גבול ברורה ללא השפלה ברבים, חום וביטחון, ושימוש חכם בקרבה פיזית — להתקדם בנחת לעבר השורה האחורית במקום לצעוק מהסטנדר הקדמי).
   - **סימני ידיים ושפת גוף לא-מילולית!** אם המלמד משתמש בסימן יד ברור ושקט — כגון **הנחת אצבע על השפתיים (סימן שקט)**, כף יד פתוחה ורגועה לעצירה, הצבעה שקטה לעבר הספר, תנועת הרגעה עם הידיים, או מבט שקט ויציב עם התקרבות — זוהי טכניקת משמעת מצוינת ומקצועית ביותר! גם אם המלמד לא דיבר כלל והגיב רק בסימן יד ברור ושפת גוף, הכיתה צריכה להבחין בסימן ולהגיב בהרגעה מיידית (calmDelta חיובי בין +14 ל-+28), והמאמן חייב **לציין במפורש** את סימן היד המדויק שנראה בתמונות (למשל "הנחת האצבע על השפתיים לסימן שקט") במשוב החיובי ובסעיף שפת הגוף!
   - משמעת טובה (קול יציב ונעים או סימן יד שקט וברור, קשר עין, התקרבות לשורה שבה מתרחשת ההפרעה, הערכה ללימוד תוך הצבת גבול) גורמת לבנים להירגע, להזדקף, להתנצל בדרך ארץ ("סליחה הרבי"), לפתוח את הספר או להצביע יפה (calmDelta בין +12 ל-+32).
   - משמעת לקויה (צעקות, ציניות, הלבנת פנים מול הכיתה, טון לחוץ או מהוסס, התעלמות מהפרעה בשורה האחורית ממרחק 5 רגל בלי לזוז ובלי סימן ברור, יציבה שפופה או מבט כועס) גורמת לתגובת נגד מציאותית: הבנים מתגוננים, מצחקקים בשקט, מתלחששים חזק יותר, מתופפים בעצבנות או מסיחים תלמידים שכנים (calmDelta בין -10 ל--30).
   - משמעת מעורבת (מילים טובות אך בטון ממהר/חד, או קרבה טובה עם ניסוח ארוך ומעורפל) מניבה הרגעה חלקית בלבד (calmDelta בין +2 ל-+10).
2. הענק תמיד אימון מאוזן, מעודד ומעשי בעברית:
   - תמיד כלול "positiveFeedback" כנה ומדויק שמציין לפחות חוזקה אחת ברורה לפני ההצעות לשיפור (כולל התייחסות ישירה לסימן יד או מחווה שנראו במצלמה!).
   - תן הצעות מעשיות ותמציתיות (1–2 משפטים חדים לכל סעיף):
     * "textAndWords": דיוק הניסוח והשפה החינוכית (ואם המלמד בחר בתגובה שקטה ללא מילים באמצעות סימן יד, שבח את השתיקה המכוונת והצע מה כדאי לומר במידת הצורך לאחר שהכיתה נרגעת).
     * "toneAndVoice": אינטונציה, קצב, השהיה ועוצמת קול (התייחס ישירות להקלטה אם צורפה, או לשימוש המושכל בשקט).
     * "bodyLanguageAndPosture": התייחס **במפורש** לתנועות הידיים וסימני הידיים הנראים ברצף הפריימים (אצבע על הפה לשקט, כף יד, הצבעה, זרועות שלובות וכו׳), ליציבה, לכתפיים ולניצול הקרבה הפיזית בכיתה.
     * "facialExpression": הבעת פנים וקשר עין לאורך רצף הפריימים מהמצלמה (אם לא צורפו תמונות, ציין זאת בקצרה ותן הכוונה להבעת הפנים הרצויה).
3. החזר studentReactions עבור כל 12 התלמידים ברשימה, תוך שימוש בשמותיהם בעברית ובערכי action תקניים בלבד: ${VALID_ACTIONS.join(", ")}. הוסף שורות דיאלוג קצרות ואותנטיות בעברית ישראלית טבעית של ילדי כיתה ה׳ בישראל (ללא כוכביות, ללא "ששש" או "פססט" וללא תיאורי פעולה) ל-1 עד 3 תלמידים מרכזיים שהגיבו בקול.`;

      const rawFrames: string[] = [];
      if (Array.isArray(imageFramesBase64) && imageFramesBase64.length > 0) {
        for (const frame of imageFramesBase64.slice(0, 5)) {
          const clean = String(frame || "").replace(/^data:[^,]+,/, "").trim();
          if (clean.length > 100) rawFrames.push(clean);
        }
      } else if (imageBase64) {
        const clean = imageBase64.replace(/^data:[^,]+,/, "").trim();
        if (clean.length > 100) rawFrames.push(clean);
      }

      const frameContextNote =
        rawFrames.length > 0
          ? `מצורפים ${rawFrames.length} פריימים כרונולוגיים מהמצלמה בזמן תגובת המלמד (מתחילת התגובה ועד סופה). בדוק אותם בקפידה כדי לזהות כל סימן יד (כגון אצבע על השפתיים לשקט, כף יד פתוחה, הצבעה לספר), הבעת פנים, קשר עין ויציבה!`
          : `לא צורפו תמונות מצלמה לתגובה זו.`;

      const promptText = `תרחיש: ${scenarioTitle} (${scenarioSubject})
תיאור המצב: ${scenarioSummary}
תלמידים מרכזיים באירוע: ${focusStudentIds.join(", ")}
כל תלמידי הכיתה: ${studentDirectory}
מרחק המלמד כעת: ${proximityFeet.toFixed(1)} רגל (${proximityLabel})
מדד הרוגע הכיתתי הנוכחי: ${currentCalmScore}/100
${frameContextNote}
פניות אחרונות:
${historySummary}

דברי המלמד כעת:
"${teacherMessage || "(המלמד הגיב באופן לא מילולי באמצעות שפת גוף/סימן יד או הקלטה קולית — נתח היטב את רצף הפריימים מהמצלמה והשמע אם צורף)"}"

הערך את יעילות תגובת המלמד (כולל סימני ידיים ותגובות שקטות), צור תגובות מציאותיות לכל 12 הבנים בכיתה, והחזר משוב אימון מלא בעברית.`;

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      for (const frameData of rawFrames) {
        parts.push({
          inlineData: {
            mimeType: "image/jpeg",
            data: frameData,
          },
        });
      }

      if (audioBase64 && audioMimeType) {
        const cleanAudioData = audioBase64.replace(/^data:[^,]+,/, "").trim();
        const normalizedMime = audioMimeType.split(";")[0].trim() || "audio/webm";
        if (cleanAudioData.length > 100) {
          parts.push({
            inlineData: {
              mimeType: normalizedMime,
              data: cleanAudioData,
            },
          });
        }
      }

      parts.push({ text: promptText });

      const callEvaluateWithRetry = async () => {
        const rawAttempts: Array<{ model: string; useThinking: boolean; timeoutMs: number; delayMs: number }> = [
          { model: "gemini-4-hydrogen", useThinking: true, timeoutMs: 26000, delayMs: 0 },
          { model: "gemini-3.5-flash-lite", useThinking: false, timeoutMs: 20000, delayMs: 250 },
          { model: "gemini-4-hydrogen", useThinking: true, timeoutMs: 20000, delayMs: 300 },
        ];
        const availableAttempts = rawAttempts.filter((a) => !isModelOnCooldown(a.model));
        const attempts = availableAttempts.length > 0 ? availableAttempts : [rawAttempts[0]];

        let lastErr: unknown;
        for (let i = 0; i < attempts.length; i++) {
          const step = attempts[i];
          if (i > 0 && isModelOnCooldown(step.model)) continue;
          if (step.delayMs > 0) {
            await new Promise((r) => setTimeout(r, step.delayMs));
          }
          try {
            const callPromise = ai.models.generateContent({
              model: step.model,
              contents: { parts },
              config: {
                systemInstruction,
                ...(step.useThinking
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    disciplineQuality: {
                      type: Type.STRING,
                      description: "One of: excellent, effective, mixed, poor",
                    },
                    calmDelta: {
                      type: Type.INTEGER,
                      description: "Change in classroom calm score from -35 to +35",
                    },
                    classResponseSummary: {
                      type: Type.STRING,
                      description: "משפט אחד בעברית המתאר כיצד הכיתה מגיבה כעת",
                    },
                    positiveFeedback: {
                      type: Type.STRING,
                      description: "משוב חיובי ומחזק בעברית על מה שהמלמד עשה היטב",
                    },
                    textAndWords: {
                      type: Type.STRING,
                      description: "הצעת שיפור בעברית לניסוח ולמילים",
                    },
                    toneAndVoice: {
                      type: Type.STRING,
                      description: "הצעת שיפור בעברית לטון הדיבור, הקצב והעוצמה",
                    },
                    bodyLanguageAndPosture: {
                      type: Type.STRING,
                      description: "הצעת שיפור בעברית לשפת הגוף, היציבה והשימוש בקרבה",
                    },
                    facialExpression: {
                      type: Type.STRING,
                      description: "הצעת שיפור בעברית להבעת הפנים וקשר העין",
                    },
                    nextStepPrompt: {
                      type: Type.STRING,
                      description: "צעד מעשי אחד בעברית שהמלמד יכול לנסות כעת",
                    },
                    studentReactions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          studentId: { type: Type.STRING },
                          name: { type: Type.STRING },
                          row: { type: Type.INTEGER },
                          action: { type: Type.STRING },
                          dialogue: { type: Type.STRING },
                          emotion: { type: Type.STRING },
                        },
                        required: ["studentId", "name", "row", "action", "emotion"],
                      },
                    },
                  },
                  required: [
                    "disciplineQuality",
                    "calmDelta",
                    "classResponseSummary",
                    "positiveFeedback",
                    "textAndWords",
                    "toneAndVoice",
                    "bodyLanguageAndPosture",
                    "facialExpression",
                    "nextStepPrompt",
                    "studentReactions",
                  ],
                },
              },
            });

            const timeoutPromise = new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("503 TIMEOUT")), step.timeoutMs)
            );

            return await Promise.race([callPromise, timeoutPromise]);
          } catch (err) {
            lastErr = err;
            const errText = err instanceof Error ? err.message : String(err);
            const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(errText);
            if (isQuota) {
              markModelRateLimited(step.model, errText);
            }
            const isTransient = isQuota || /503|UNAVAILABLE|high demand|TIMEOUT/i.test(errText);
            if (!isTransient || i === attempts.length - 1) {
              throw err;
            }
          }
        }
        throw lastErr;
      };

      const response = await callEvaluateWithRetry();

      const rawText = (response.text ?? "{}")
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/```$/, "")
        .trim();
      const parsed = JSON.parse(rawText);

      const normalizedQuality = (["excellent", "effective", "mixed", "poor"].includes(
        parsed.disciplineQuality
      )
        ? parsed.disciplineQuality
        : "mixed") as "excellent" | "effective" | "mixed" | "poor";

      const clampedDelta = Math.max(-35, Math.min(35, Number(parsed.calmDelta) || 0));
      const updatedCalmScore = Math.max(5, Math.min(100, currentCalmScore + clampedDelta));

      const reactionMap = new Map<string, any>();
      if (Array.isArray(parsed.studentReactions)) {
        for (const r of parsed.studentReactions) {
          if (r?.studentId) {
            reactionMap.set(String(r.studentId).toLowerCase(), r);
          }
        }
      }

      const normalizedReactions = students.map((student) => {
        const found = reactionMap.get(student.id.toLowerCase());
        const action =
          found && VALID_ACTIONS.includes(found.action)
            ? found.action
            : updatedCalmScore >= 70
              ? "attentive"
              : updatedCalmScore >= 45
                ? "fidgeting"
                : "whispering";
        return {
          studentId: student.id,
          name: student.name,
          row: student.row,
          action,
          dialogue: found?.dialogue ? String(found.dialogue) : undefined,
          emotion: found?.emotion ? String(found.emotion) : "מרוכז",
        };
      });

      res.json({
        disciplineQuality: normalizedQuality,
        calmDelta: clampedDelta,
        updatedCalmScore,
        classResponseSummary: parsed.classResponseSummary,
        positiveFeedback: parsed.positiveFeedback,
        textAndWords: parsed.textAndWords,
        toneAndVoice: parsed.toneAndVoice,
        bodyLanguageAndPosture: parsed.bodyLanguageAndPosture,
        facialExpression: parsed.facialExpression,
        nextStepPrompt: parsed.nextStepPrompt,
        studentReactions: normalizedReactions,
      });
    } catch (error: unknown) {
      const rawMsg =
        error instanceof Error ? error.message : "אירעה שגיאה בהערכת תגובת המלמד.";
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(rawMsg);
      const isBusy = !isQuota && /503|UNAVAILABLE|high demand|TIMEOUT/i.test(rawMsg);
      if (isQuota || isBusy) {
        console.warn("Coach evaluation rate/availability notice:", rawMsg.slice(0, 220));
      } else {
        console.error("Coach evaluation error:", error);
      }
      const message = isQuota
        ? "מכסת הבקשות לדקה של מנוע האימון הגיעה למגבלה זמנית. נא להמתין כ-30–60 שניות ולנסות שוב, או לבדוק את מפתח ה-API בהגדרות Secrets."
        : isBusy
          ? "מנוע האימון עמוס באופן זמני. נא להמתין רגע ולנסות לשלוח שוב."
          : rawMsg;
      res.status(isQuota ? 429 : isBusy ? 503 : 500).json({ error: message });
    }
  });

  app.post("/api/coach/evaluate-routine", async (req, res) => {
    try {
      const body = req.body as {
        teacherMessage?: string;
        imageFramesBase64?: string[];
        imageBase64?: string;
        audioBase64?: string;
        audioMimeType?: string;
        usedBoardWrite?: boolean;
        usedTimerPress?: boolean;
        bonusPointsWritten?: number;
        durationSeconds?: number;
        students: Array<{ id: string; name: string; row: 1 | 2 | 3 }>;
      };

      const {
        teacherMessage = "",
        imageFramesBase64,
        imageBase64,
        audioBase64,
        audioMimeType,
        usedBoardWrite = false,
        usedTimerPress = false,
        bonusPointsWritten = 0,
        durationSeconds = 0,
        students = [],
      } = body;

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: "מפתח ה-API אינו מוגדר בשרת. יש להגדיר אותו בהגדרות הסודות.",
        });
        return;
      }

      const studentDirectory = students
        .map((s) => `${s.id} (${s.name}, שורה ${s.row})`)
        .join(", ");

      const systemInstruction = `אתה מנטור פדגוגי בכיר לחינוך חרדי ומנהל הכשרה של "תוכנית שני השבועות" לבניית שגרת פתיחת שיעור בכיתה ה׳ בנים.
המלמד ביצע כעת תרגול מלא של שגרת "תוכנית שני השבועות" מול כיתה רועשת שתלמידיה עומדים מחוץ למקומותיהם.

שלבי השגרה האידיאלית שעל המלמד להפגין (חשוב: זהו תרגול משחק תפקידים / "כאילו" — המלמד אינו נדרש לכתוב בפועל על הלוח או ללחוץ על טיימר פיזי!):
1. כניסה רגועה וכתיבה מדומה ("כאילו") על הלוח של שם השיעור, הספר והעמוד (או אמירה בקול מה נכתב על הלוח).
2. הרמת יד לסימן עצירה והורדת 5 האצבעות זו אחר זו בקצב רגוע (אגודל -> מורה -> אמה -> קמיצה -> זרת, כ~שנייה בין אצבע לאצבע) עד לסגירת היד לשקט מוחלט.
3. מתן שבח ברור ("יפה מאוד כיתה שהשתתקתם בזמן") וכתיבה מדומה ("כאילו") של "+2" בפינת הלוח (בתנועת יד או באמירה בקול).
4. הדגמה מדומה ("כאילו") של הפעלת הטיימר על השולחן והנחיה רגועה וסמכותית: "שתי דקות לפתוח ספרים בעמוד ולשבת בשקט במקום".
5. סריקה של הכיתה תוך חיזוקים אישיים ספציפיים בשמות התלמידים ("יפה מאוד דוד שהספר פתוח, יוסי פתח, משה מצוין, שימי יפה מאוד...").
6. סימן עצירה שני עם הורדת 5 האצבעות, שבח סיום ("כל הכבוד כיתה שישבתם בשקט עם ספרים פתוחים בתוך שתי דקות") והוספה מדומה של דקה נוספת ("+1") ללוח.

כללי הערכה ותגובה מציאותית של הכיתה:
- כתיבה וטיימר במשחק תפקידים ("כאילו"): לעולם אל תדרוש כתיבה פיזית אמיתית על הלוח ואל תוריד ניקוד על היעדר כתיבה ממשית! תן קרדיט מלא אם המלמד דימה כתיבה/טיימר באוויר או הזכיר זאת בקולו.
- סמכותיות + חמימות וידידותיות: הקול, שפת הגוף והבעת הפנים צריכים לשדר ביטחון, נוכחות רגועה וחיוך חינוכי חם (לא צעקות ולא היסוס).
- כלל הישיבה המדורגת: לאחר שהמלמד מורה לפתוח ספרים ולשבת, רק 2 תלמידים מתיישבים תחילה. שאר התלמידים מתיישבים בהדרגה רק כאשר המלמד משבח אישית תלמידים שהתיישבו (+1 לכל שבח) או נותן בקשה טובה, ברורה, רגועה ונעימה לכלל הכיתה.
- אם המלמד ביצע היטב את השגרה וחיזק תלמידים בשבח אישי או נתן בקשה טובה וברורה (excellent / effective): הבנים נרגעים ומתיישבים במהירות ובסדר (settleDurationSeconds בין 2 ל-4, seatedStudentsTarget = 12, calmDelta חיובי גדול).
- אם המלמד רק הורה לשבת ולא חיזק תלמידים בשבחים אישיים וגם לא נתן בקשה טובה, או שדילג על סימן היד/הורדת האצבעות או צעק (mixed / poor): רק 2 עד 7 תלמידים מתיישבים באיטיות והיתר נשארים עומדים/מפטפטים (settleDurationSeconds בין 9 ל-15, seatedStudentsTarget בין 2 ל-7, calmDelta נמוך או שלילי).
- בדוק בקפידה את רצף הפריימים מהמצלמה כדי לראות אם הרים יד לסימן עצירה, הוריד אצבעות והפגין הבעת פנים סמכותית אך ידידותית.
- החזר ב-studentReactions תגובות ל-4 התלמידים המרכזיים (david, yossi, moshe, shimmy) ועוד עד 2 תלמידים בולטים; את שאר התלמידים השרת משלים אוטומטית כדי לחסוך זמן תגובה.
- החזר את כל הטקסטים בעברית חמה, מדויקת, קצרה ומעודדת (1-2 משפטים לכל סעיף), וציין תמיד positiveFeedback לפני ההצעות לשיפור.`;

      const rawFrames: string[] = [];
      if (Array.isArray(imageFramesBase64) && imageFramesBase64.length > 0) {
        const cleanAll = imageFramesBase64
          .map((f) => String(f || "").replace(/^data:[^,]+,/, "").trim())
          .filter((c) => c.length > 100);
        const maxFrames = 5;
        if (cleanAll.length <= maxFrames) {
          rawFrames.push(...cleanAll);
        } else {
          for (let idx = 0; idx < maxFrames; idx++) {
            const pick = Math.round((idx * (cleanAll.length - 1)) / (maxFrames - 1));
            rawFrames.push(cleanAll[pick]);
          }
        }
      } else if (imageBase64) {
        const clean = imageBase64.replace(/^data:[^,]+,/, "").trim();
        if (clean.length > 100) rawFrames.push(clean);
      }

      const promptText = `רשימת התלמידים בכיתה: ${studentDirectory}
משך התרגול של המלמד: ${Math.round(durationSeconds)} שניות
התרגול מתבצע במשחק תפקידים ("כאילו" — ללא כתיבה ממשית על הלוח או לחיצה על טיימר פיזי).
מספר פריימים כרונולוגיים מהמצלמה המצורפים: ${rawFrames.length}

תמליל דברי המלמד:
"${teacherMessage || "(המלמד תרגל במצלמה / בהקלטה קולית — נתח את הפריימים והשמע המצורפים)"}"

הערך את תרגול "תוכנית שני השבועות", קבע תוך כמה שניות הכיתה מצליחה להתיישב בשקט (settleDurationSeconds) וכמה תלמידים מתיישבים עם ספר פתוח (seatedStudentsTarget מתוך 12), ספק רשימת בדיקה תמציתית ל-6 השלבים (stepChecks), תגובות לתלמידים המרכזיים (david, yossi, moshe, shimmy), ומשוב אימון תמציתי ומלא בעברית.`;

      const cleanAudioData =
        audioBase64 && audioMimeType
          ? audioBase64.replace(/^data:[^,]+,/, "").trim()
          : "";
      const normalizedMime = audioMimeType
        ? audioMimeType.split(";")[0].trim() || "audio/webm"
        : "audio/webm";
      const hasAttachableAudio =
        cleanAudioData.length > 100 && cleanAudioData.length <= 2_800_000;

      const buildParts = (includeAudio: boolean, frameCap: number) => {
        const built: Array<
          | { text: string }
          | { inlineData: { mimeType: string; data: string } }
        > = [];
        for (const frameData of rawFrames.slice(0, frameCap)) {
          built.push({
            inlineData: {
              mimeType: "image/jpeg",
              data: frameData,
            },
          });
        }
        if (includeAudio && hasAttachableAudio) {
          built.push({
            inlineData: {
              mimeType: normalizedMime,
              data: cleanAudioData,
            },
          });
        }
        built.push({ text: promptText });
        return built;
      };

      const rawAttempts: Array<{
        model: string;
        useThinking: boolean;
        timeoutMs: number;
        delayMs: number;
        includeAudio: boolean;
        frameCap: number;
      }> = [
        { model: "gemini-4-hydrogen", useThinking: true, timeoutMs: 30000, delayMs: 0, includeAudio: true, frameCap: 4 },
        { model: "gemini-3.5-flash-lite", useThinking: false, timeoutMs: 22000, delayMs: 250, includeAudio: true, frameCap: 4 },
        { model: "gemini-4-hydrogen", useThinking: true, timeoutMs: 22000, delayMs: 300, includeAudio: false, frameCap: 2 },
      ];
      const availableAttempts = rawAttempts.filter((a) => !isModelOnCooldown(a.model));
      const attempts = availableAttempts.length > 0 ? availableAttempts : [rawAttempts[0]];

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastErr: unknown;
      for (let i = 0; i < attempts.length; i++) {
        const step = attempts[i];
        if (i > 0 && isModelOnCooldown(step.model)) continue;
        if (step.delayMs > 0) await new Promise((r) => setTimeout(r, step.delayMs));
        try {
          const callPromise = ai.models.generateContent({
            model: step.model,
            contents: { parts: buildParts(step.includeAudio, step.frameCap) },
            config: {
              systemInstruction,
              ...(step.useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  disciplineQuality: {
                    type: Type.STRING,
                    enum: ["excellent", "effective", "mixed", "poor"],
                  },
                  calmDelta: { type: Type.INTEGER },
                  settleDurationSeconds: { type: Type.INTEGER },
                  seatedStudentsTarget: { type: Type.INTEGER },
                  classResponseSummary: { type: Type.STRING },
                  positiveFeedback: { type: Type.STRING },
                  textAndWords: { type: Type.STRING },
                  toneAndVoice: { type: Type.STRING },
                  bodyLanguageAndPosture: { type: Type.STRING },
                  facialExpression: { type: Type.STRING },
                  nextStepPrompt: { type: Type.STRING },
                  stepChecks: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        stepTitle: { type: Type.STRING },
                        status: {
                          type: Type.STRING,
                          enum: ["done", "partial", "missed"],
                        },
                        note: { type: Type.STRING },
                      },
                      required: ["stepTitle", "status", "note"],
                    },
                  },
                  studentReactions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        studentId: { type: Type.STRING },
                        name: { type: Type.STRING },
                        row: { type: Type.INTEGER },
                        action: {
                          type: Type.STRING,
                          enum: ["attentive", "calming", "whispering", "fidgeting", "laughing", "out_of_seat"],
                        },
                        dialogue: { type: Type.STRING },
                        emotion: { type: Type.STRING },
                      },
                      required: ["studentId", "name", "row", "action", "emotion"],
                    },
                  },
                },
                required: [
                  "disciplineQuality",
                  "calmDelta",
                  "settleDurationSeconds",
                  "seatedStudentsTarget",
                  "classResponseSummary",
                  "positiveFeedback",
                  "textAndWords",
                  "toneAndVoice",
                  "bodyLanguageAndPosture",
                  "facialExpression",
                  "nextStepPrompt",
                  "stepChecks",
                  "studentReactions",
                ],
              },
            },
          });

          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("503 TIMEOUT")), step.timeoutMs)
          );
          response = await Promise.race([callPromise, timeoutPromise]);
          break;
        } catch (err) {
          lastErr = err;
          const errText = err instanceof Error ? err.message : String(err);
          const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(errText);
          if (isQuota) {
            markModelRateLimited(step.model, errText);
          }
          const isTransient = isQuota || /503|UNAVAILABLE|high demand|TIMEOUT/i.test(errText);
          if (!isTransient || i === attempts.length - 1) throw err;
        }
      }

      if (!response) throw lastErr;

      const rawText = (response.text ?? "{}")
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/```$/, "")
        .trim();
      const parsed = JSON.parse(rawText);

      const normalizedQuality = (["excellent", "effective", "mixed", "poor"].includes(
        parsed.disciplineQuality
      )
        ? parsed.disciplineQuality
        : "mixed") as "excellent" | "effective" | "mixed" | "poor";

      const clampedDelta = Math.max(-35, Math.min(45, Number(parsed.calmDelta) || 0));
      const updatedCalmScore = Math.max(15, Math.min(100, 35 + clampedDelta));
      const settleDurationSeconds = Math.max(
        2,
        Math.min(16, Number(parsed.settleDurationSeconds) || (normalizedQuality === "excellent" ? 3 : 10))
      );
      const seatedStudentsTarget = Math.max(
        2,
        Math.min(12, Number(parsed.seatedStudentsTarget) || (normalizedQuality === "excellent" || normalizedQuality === "effective" ? 12 : 5))
      );

      const reactionMap = new Map<string, any>();
      if (Array.isArray(parsed.studentReactions)) {
        for (const r of parsed.studentReactions) {
          if (r?.studentId) reactionMap.set(String(r.studentId).toLowerCase(), r);
        }
      }

      const normalizedReactions = students.map((student) => {
        const found = reactionMap.get(student.id.toLowerCase());
        const action =
          found && VALID_ACTIONS.includes(found.action)
            ? found.action
            : updatedCalmScore >= 68
              ? "attentive"
              : "fidgeting";
        return {
          studentId: student.id,
          name: student.name,
          row: student.row,
          action,
          dialogue: found?.dialogue ? String(found.dialogue) : undefined,
          emotion: found?.emotion ? String(found.emotion) : "קשוב",
        };
      });

      const stepChecks = Array.isArray(parsed.stepChecks)
        ? parsed.stepChecks.slice(0, 6).map((c: any) => ({
            stepTitle: String(c?.stepTitle || ""),
            status: (["done", "partial", "missed"].includes(c?.status) ? c.status : "partial") as
              | "done"
              | "partial"
              | "missed",
            note: String(c?.note || ""),
          }))
        : [];

      res.json({
        disciplineQuality: normalizedQuality,
        calmDelta: clampedDelta,
        updatedCalmScore,
        settleDurationSeconds,
        seatedStudentsTarget,
        stepChecks,
        classResponseSummary: parsed.classResponseSummary,
        positiveFeedback: parsed.positiveFeedback,
        textAndWords: parsed.textAndWords,
        toneAndVoice: parsed.toneAndVoice,
        bodyLanguageAndPosture: parsed.bodyLanguageAndPosture,
        facialExpression: parsed.facialExpression,
        nextStepPrompt: parsed.nextStepPrompt,
        studentReactions: normalizedReactions,
      });
    } catch (error: unknown) {
      const rawMsg =
        error instanceof Error ? error.message : "אירעה שגיאה בהערכת תרגול תוכנית שני השבועות.";
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(rawMsg);
      const isBusy = !isQuota && /503|UNAVAILABLE|high demand|TIMEOUT/i.test(rawMsg);
      if (isQuota || isBusy) {
        console.warn("Two-week routine rate/availability notice:", rawMsg.slice(0, 220));
      } else {
        console.error("Two-week routine evaluation error:", error);
      }
      const message = isQuota
        ? "מכסת הבקשות לדקה של מנוע האימון הגיעה למגבלה זמנית. נא להמתין כ-30–60 שניות וללחוץ ״נסה שוב להערכה״, או לבדוק את המפתח בהגדרות Secrets."
        : isBusy
          ? "מנוע האימון עמוס באופן זמני. נא להמתין רגע ולנסות לשלוח שוב."
          : rawMsg;
      res.status(isQuota ? 429 : isBusy ? 503 : 500).json({ error: message });
    }
  });

  app.post("/api/coach/evaluate-lesson-flow", async (req, res) => {
    try {
      const body = req.body as {
        teacherMessage?: string;
        imageFramesBase64?: string[];
        imageBase64?: string;
        audioBase64?: string;
        audioMimeType?: string;
        completedSceneIds?: number[];
        closestProximityFeet?: number;
        durationSeconds?: number;
        students: Array<{ id: string; name: string; row: 1 | 2 | 3 }>;
      };

      const {
        teacherMessage = "",
        imageFramesBase64,
        imageBase64,
        audioBase64,
        audioMimeType,
        completedSceneIds = [],
        closestProximityFeet = 5.0,
        durationSeconds = 0,
        students = [],
      } = body;

      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: "מפתח ה-API אינו מוגדר בשרת. יש להגדיר אותו בהגדרות הסודות.",
        });
        return;
      }

      const studentDirectory = students
        .map((s) => `${s.id} (${s.name}, שורה ${s.row})`)
        .join(", ");

      const systemInstruction = `אתה מנטור פדגוגי בכיר לניהול כיתה רגוע, סמכותי ומכבד בתלמוד תורה / בית ספר (כיתה ה׳ בנים).
המלמד תרגל כעת את סצנות 2 עד 9 מהמשך השיעור מול תלמיד מרכזי בשם איתי (itai) הממשיך להסיח את הדעת תוך כדי מהלך השיעור:
2. סצנה 2 — פנייה שקטה ואישית לאיתי: מבט רגוע, התקרבות קלה ופנייה בשם בקול שקט בלי לעצור את כל השיעור ובלי להביך ("איתי, אני מבקש שתצטרף אלינו ותתארגן").
3. סצנה 3 — התחלת השיעור מהלוח: הוראה קצרה וברורה לפתיחת מחברות ("פתחו בבקשה מחברות... תסתכלו על הלוח").
4. סצנה 4 — קרבה פיזית תוך כדי המשך לימוד: כשהפרעה חוזרת, התקרבות הדרגתית לאזור השולחן בלי להפסיק להסביר את השיעור ובלי ויכוח.
5. סצנה 5 — הצבת גבול ברור: עצירה ליד השולחן, הצבעה על השאלה במחברת (ולא על התלמיד), ואמירה עניינית ללא חזרות מיותרות ("איתי, עכשיו עובדים, תתחיל בבקשה בשאלה הראשונה").
6. סצנה 6 — חיזוק חיובי מיידי לאיתי: כשהוא פותח מחברת ומתחיל לכתוב, חיוך קטן ושבח קצר וספציפי בלי להזכיר את ההפרעה ("יפה איתי, תודה שהתחלת לעבוד").
7. סצנה 7 — חיזוק הכיתה כולה: חזרה למרכז ושבח חם לתלמידים העובדים בשקט ("אני רואה שרבים מכם התחילו לעבוד בצורה מסודרת, מצוין").
8. סצנה 8 — הצעת בחירה מובנית: כשההפרעה שבה, הצעת שתי אפשרויות מקובלות בטון ענייני וללא מאבק כוח ("להמשיך לעבוד כאן או לעבור לשולחן הפנוי כדי להתרכז — תבחר בבקשה").
9. סצנה 9 — חזרה מיידית ללמידה: ברגע שאיתי חוזר לעבודה, המשך השיעור מיד בלי להיתקע בהפרעה ("מצוין. עכשיו נבדוק יחד איך פותרים את השאלה").

הנחיות הערכה:
- בדוק את הפריימים, השמע, הקרבה הפיזית והתמליל (בעברית או באנגלית).
- הענק משוב חיובי כן ומדויק קודם כל, ולאחריו המלצות קצרות ומעשיות בעברית על ניסוח, טון, שפת גוף/קרבה והבעת פנים.
- החזר ב-stepChecks רשימת 8 סצנות (סצנות 2–9) עם סטטוס done / partial / missed והערה קצרה.
- החזר ב-studentReactions תגובות ל-itai ועוד 3–4 תלמידים מרכזיים.`;

      const rawFrames: string[] = [];
      if (Array.isArray(imageFramesBase64) && imageFramesBase64.length > 0) {
        const cleanAll = imageFramesBase64
          .map((f) => String(f || "").replace(/^data:[^,]+,/, "").trim())
          .filter((c) => c.length > 100);
        const maxFrames = 4;
        if (cleanAll.length <= maxFrames) {
          rawFrames.push(...cleanAll);
        } else {
          for (let idx = 0; idx < maxFrames; idx++) {
            const pick = Math.round((idx * (cleanAll.length - 1)) / (maxFrames - 1));
            rawFrames.push(cleanAll[pick]);
          }
        }
      } else if (imageBase64) {
        const clean = imageBase64.replace(/^data:[^,]+,/, "").trim();
        if (clean.length > 100) rawFrames.push(clean);
      }

      const cleanAudioData =
        audioBase64 && audioMimeType
          ? audioBase64.replace(/^data:[^,]+,/, "").trim()
          : "";
      const normalizedMime = audioMimeType
        ? audioMimeType.split(";")[0].trim() || "audio/webm"
        : "audio/webm";
      const hasAttachableAudio =
        cleanAudioData.length > 100 && cleanAudioData.length <= 2_800_000;

      const promptText = `רשימת התלמידים: ${studentDirectory}
משך התרגול: ${Math.round(durationSeconds)} שניות
המרחק הקרוב ביותר אליו התקרב המלמד במעבר: ${Number(closestProximityFeet).toFixed(1)} רגל (5.0=קדמת הכיתה, 1.0=ליד השולחן)
הסצנות שבוצעו במהלך הסימולציה מתוך [2..9]: ${completedSceneIds.length > 0 ? completedSceneIds.join(", ") : "טרם דווחו סצנות"}
מספר פריימים מצורפים: ${rawFrames.length}

דברי המלמד בתרגול:
"${teacherMessage || "(המלמד תרגל במצלמה / בהקלטה קולית — נתח את הפריימים והשמע)"}"

הערך את תרגול סצנות 2–9, ספק stepChecks לכל 8 הסצנות (2 עד 9), תגובות לתלמידים ומשוב אימון מלא בעברית.`;

      const buildParts = (includeAudio: boolean, frameCap: number) => {
        const built: Array<
          | { text: string }
          | { inlineData: { mimeType: string; data: string } }
        > = [];
        for (const frameData of rawFrames.slice(0, frameCap)) {
          built.push({ inlineData: { mimeType: "image/jpeg", data: frameData } });
        }
        if (includeAudio && hasAttachableAudio) {
          built.push({ inlineData: { mimeType: normalizedMime, data: cleanAudioData } });
        }
        built.push({ text: promptText });
        return built;
      };

      const rawAttempts: Array<{
        model: string;
        useThinking: boolean;
        timeoutMs: number;
        delayMs: number;
        includeAudio: boolean;
        frameCap: number;
      }> = [
        { model: "gemini-4-hydrogen", useThinking: true, timeoutMs: 30000, delayMs: 0, includeAudio: true, frameCap: 4 },
        { model: "gemini-3.5-flash-lite", useThinking: false, timeoutMs: 22000, delayMs: 250, includeAudio: true, frameCap: 4 },
        { model: "gemini-4-hydrogen", useThinking: true, timeoutMs: 22000, delayMs: 400, includeAudio: false, frameCap: 2 },
      ];
      const availableAttempts = rawAttempts.filter((a) => !isModelOnCooldown(a.model));
      const attempts = availableAttempts.length > 0 ? availableAttempts : [rawAttempts[0]];

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let lastErr: unknown;
      for (let i = 0; i < attempts.length; i++) {
        const step = attempts[i];
        if (i > 0 && isModelOnCooldown(step.model)) continue;
        if (step.delayMs > 0) await new Promise((r) => setTimeout(r, step.delayMs));
        try {
          const callPromise = ai.models.generateContent({
            model: step.model,
            contents: { parts: buildParts(step.includeAudio, step.frameCap) },
            config: {
              systemInstruction,
              ...(step.useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  disciplineQuality: {
                    type: Type.STRING,
                    enum: ["excellent", "effective", "mixed", "poor"],
                  },
                  calmDelta: { type: Type.INTEGER },
                  completedScenesCount: { type: Type.INTEGER },
                  classResponseSummary: { type: Type.STRING },
                  positiveFeedback: { type: Type.STRING },
                  textAndWords: { type: Type.STRING },
                  toneAndVoice: { type: Type.STRING },
                  bodyLanguageAndPosture: { type: Type.STRING },
                  facialExpression: { type: Type.STRING },
                  nextStepPrompt: { type: Type.STRING },
                  stepChecks: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        stepTitle: { type: Type.STRING },
                        status: {
                          type: Type.STRING,
                          enum: ["done", "partial", "missed"],
                        },
                        note: { type: Type.STRING },
                      },
                      required: ["stepTitle", "status", "note"],
                    },
                  },
                  studentReactions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        studentId: { type: Type.STRING },
                        name: { type: Type.STRING },
                        row: { type: Type.INTEGER },
                        action: {
                          type: Type.STRING,
                          enum: VALID_ACTIONS as unknown as string[],
                        },
                        dialogue: { type: Type.STRING },
                        emotion: { type: Type.STRING },
                      },
                      required: ["studentId", "name", "row", "action", "emotion"],
                    },
                  },
                },
                required: [
                  "disciplineQuality",
                  "calmDelta",
                  "completedScenesCount",
                  "classResponseSummary",
                  "positiveFeedback",
                  "textAndWords",
                  "toneAndVoice",
                  "bodyLanguageAndPosture",
                  "facialExpression",
                  "nextStepPrompt",
                  "stepChecks",
                  "studentReactions",
                ],
              },
            },
          });

          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("503 TIMEOUT")), step.timeoutMs)
          );
          response = await Promise.race([callPromise, timeoutPromise]);
          break;
        } catch (err) {
          lastErr = err;
          const errText = err instanceof Error ? err.message : String(err);
          const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(errText);
          if (isQuota) {
            markModelRateLimited(step.model, errText);
          }
          const isTransient = isQuota || /503|UNAVAILABLE|high demand|TIMEOUT/i.test(errText);
          if (!isTransient || i === attempts.length - 1) throw err;
        }
      }

      if (!response) throw lastErr;

      const rawText = (response.text ?? "{}")
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/```$/, "")
        .trim();
      const parsed = JSON.parse(rawText);

      const normalizedQuality = (["excellent", "effective", "mixed", "poor"].includes(
        parsed.disciplineQuality
      )
        ? parsed.disciplineQuality
        : "mixed") as "excellent" | "effective" | "mixed" | "poor";

      const clampedDelta = Math.max(-35, Math.min(45, Number(parsed.calmDelta) || 0));
      const updatedCalmScore = Math.max(15, Math.min(100, 58 + clampedDelta));
      const completedScenesCount = Math.max(
        0,
        Math.min(8, Number(parsed.completedScenesCount) || completedSceneIds.length)
      );

      const reactionMap = new Map<string, any>();
      if (Array.isArray(parsed.studentReactions)) {
        for (const r of parsed.studentReactions) {
          if (r?.studentId) reactionMap.set(String(r.studentId).toLowerCase(), r);
        }
      }

      const normalizedReactions = students.map((student) => {
        const found = reactionMap.get(student.id.toLowerCase());
        const action =
          found && VALID_ACTIONS.includes(found.action)
            ? found.action
            : updatedCalmScore >= 68
              ? "attentive"
              : "fidgeting";
        return {
          studentId: student.id,
          name: student.name,
          row: student.row,
          action,
          dialogue: found?.dialogue ? String(found.dialogue) : undefined,
          emotion: found?.emotion ? String(found.emotion) : "מרוכז",
        };
      });

      const stepChecks = Array.isArray(parsed.stepChecks)
        ? parsed.stepChecks.slice(0, 8).map((c: any) => ({
            stepTitle: String(c?.stepTitle || ""),
            status: (["done", "partial", "missed"].includes(c?.status) ? c.status : "partial") as
              | "done"
              | "partial"
              | "missed",
            note: String(c?.note || ""),
          }))
        : [];

      res.json({
        disciplineQuality: normalizedQuality,
        calmDelta: clampedDelta,
        updatedCalmScore,
        completedScenesCount,
        stepChecks,
        classResponseSummary: parsed.classResponseSummary,
        positiveFeedback: parsed.positiveFeedback,
        textAndWords: parsed.textAndWords,
        toneAndVoice: parsed.toneAndVoice,
        bodyLanguageAndPosture: parsed.bodyLanguageAndPosture,
        facialExpression: parsed.facialExpression,
        nextStepPrompt: parsed.nextStepPrompt,
        studentReactions: normalizedReactions,
      });
    } catch (error: unknown) {
      const rawMsg =
        error instanceof Error ? error.message : "אירעה שגיאה בהערכת תרגול סצנות השיעור.";
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(rawMsg);
      const isBusy = !isQuota && /503|UNAVAILABLE|high demand|TIMEOUT/i.test(rawMsg);
      if (isQuota || isBusy) {
        console.warn("Lesson-flow rate/availability notice:", rawMsg.slice(0, 220));
      } else {
        console.error("Lesson-flow evaluation error:", error);
      }
      const message = isQuota
        ? "מכסת הבקשות לדקה של מנוע האימון הגיעה למגבלה זמנית. נא להמתין כ-30–60 שניות ולנסות שוב, או לבדוק את המפתח בהגדרות Secrets."
        : isBusy
          ? "מנוע האימון עמוס באופן זמני. נא להמתין רגע ולנסות לשלוח שוב."
          : rawMsg;
      res.status(isQuota ? 429 : isBusy ? 503 : 500).json({ error: message });
    }
  });

  app.post("/api/coach/detect-hand-signal", async (req, res) => {
    try {
      const { imageBase64, previousHandRaised = false } = req.body as {
        imageBase64?: string;
        previousHandRaised?: boolean;
      };
      if (!imageBase64 || !process.env.GEMINI_API_KEY) {
        res.json({ handStage: "none", handSignalDetected: false, fingersOpen: 0 });
        return;
      }
      if (isModelOnCooldown("gemini-3.5-flash-lite")) {
        res.json({ handStage: "none", handSignalDetected: false, fingersOpen: 0, rateLimited: true });
        return;
      }
      const clean = imageBase64.replace(/^data:[^,]+,/, "").trim();
      if (clean.length < 100) {
        res.json({ handStage: "none", handSignalDetected: false, fingersOpen: 0 });
        return;
      }

      const contextHint = previousHandRaised
        ? "The teacher ALREADY raised their open hand earlier and is now counting fingers down toward closing their hand. Check carefully if fingers are still open (1-5 -> 'raised_open') or if the hand is now closed into a fist / all fingers dropped (0 fingers open) or lowered after finishing ('closed_after_drop')."
        : "The teacher has NOT raised a quiet-signal hand yet. Check ONLY whether the teacher is deliberately holding up an OPEN palm/hand with 3 to 5 fingers extended as a classroom halt signal ('raised_open'). If the hand is lowered, relaxed, resting, or making normal talking gestures, return 'none' (NEVER return 'closed_after_drop').";

      const callPromise = ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: {
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: clean } },
            {
              text: `${contextHint} Count how many fingers are extended/open on the raised hand (0 to 5). Return JSON with handStage ('none', 'raised_open', or 'closed_after_drop') and fingersOpen (integer 0-5).`,
            },
          ],
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              handStage: {
                type: Type.STRING,
                enum: ["none", "raised_open", "closed_after_drop"],
              },
              fingersOpen: { type: Type.INTEGER },
            },
            required: ["handStage", "fingersOpen"],
          },
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("TIMEOUT")), 3500)
      );
      const response = await Promise.race([callPromise, timeoutPromise]);
      const parsed = JSON.parse((response.text ?? "{}").trim());
      const fingersOpen = Math.max(0, Math.min(5, Number(parsed.fingersOpen) || 0));
      let handStage = String(parsed.handStage || "none");
      if (previousHandRaised) {
        if (handStage === "raised_open" && fingersOpen === 0) {
          handStage = "closed_after_drop";
        }
      } else if (handStage === "closed_after_drop" || (handStage === "raised_open" && fingersOpen < 3)) {
        handStage = "none";
      }
      res.json({
        handStage,
        handSignalDetected: handStage !== "none",
        fingersOpen,
      });
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(errText);
      if (isQuota) {
        markModelRateLimited("gemini-3.5-flash-lite", errText);
      }
      res.json({ handStage: "none", handSignalDetected: false, fingersOpen: 0, rateLimited: isQuota });
    }
  });

  app.post("/api/coach/listen-practice-turn", async (req, res) => {
    try {
      const { audioBase64, audioMimeType, alreadyRequestedBooks = false } = req.body as {
        audioBase64?: string;
        audioMimeType?: string;
        alreadyRequestedBooks?: boolean;
      };
      if (!audioBase64 || !process.env.GEMINI_API_KEY) {
        res.json({
          transcript: "",
          gaveTimerOrBooks: false,
          complimentCount: 0,
          gaveGoodRequest: false,
        });
        return;
      }
      if (isModelOnCooldown("gemini-3.5-flash-lite")) {
        res.json({
          transcript: "",
          gaveTimerOrBooks: false,
          complimentCount: 0,
          gaveGoodRequest: false,
          rateLimited: true,
        });
        return;
      }

      const cleanAudio = audioBase64.replace(/^data:[^,]+,/, "").trim();
      if (cleanAudio.length < 300) {
        res.json({
          transcript: "",
          gaveTimerOrBooks: false,
          complimentCount: 0,
          gaveGoodRequest: false,
        });
        return;
      }

      const normalizedMime = (audioMimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
      const stageNote = alreadyRequestedBooks
        ? "The teacher already gave the timer/open-books instruction earlier. Now detect if the teacher praises/compliments any seated boys ('good job', 'very good', 'well done', 'יפה מאוד', 'כל הכבוד', etc.) or gives a polite follow-up request for remaining students to sit quietly ('please everyone sit', 'waiting for everyone', 'בבקשה כולם לשבת')."
        : "Detect especially if the teacher tells the class to sit down, get in their seats, open their books, or gives them 1 or 2 minutes on the timer (in English OR Hebrew, e.g. 'you have one minute', 'you have two minutes', 'sit down quietly in place with open book', 'sit down and open your books', 'starting timer', 'יש לכם דקה', 'יש לכם שתי דקות', 'פתחו ספרים ושבו', 'שבו במקומות').";

      const callPromise = ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        contents: {
          parts: [
            { inlineData: { mimeType: normalizedMime, data: cleanAudio } },
            {
              text: `Listen to this short classroom microphone clip of a teacher speaking (in English OR Hebrew). Ignore any background noise or faint speaker bleed from boys' voices. ${stageNote} Return JSON with:
- transcript: exact words spoken by the teacher (empty string if no clear teacher speech)
- gaveTimerOrBooks: boolean (true if teacher gave timer / sit-down / in-seats / open-books instruction)
- complimentCount: integer 0..4 (number of distinct compliments/praises in this clip)
- gaveGoodRequest: boolean (true if teacher gave a calm, polite follow-up request for remaining students to sit)`,
            },
          ],
        },
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcript: { type: Type.STRING },
              gaveTimerOrBooks: { type: Type.BOOLEAN },
              complimentCount: { type: Type.INTEGER },
              gaveGoodRequest: { type: Type.BOOLEAN },
            },
            required: ["transcript", "gaveTimerOrBooks", "complimentCount", "gaveGoodRequest"],
          },
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("TIMEOUT")), 5500)
      );
      const response = await Promise.race([callPromise, timeoutPromise]);
      const parsed = JSON.parse((response.text ?? "{}").trim());
      res.json({
        transcript: typeof parsed.transcript === "string" ? parsed.transcript.trim() : "",
        gaveTimerOrBooks: Boolean(parsed.gaveTimerOrBooks),
        complimentCount: Math.max(0, Math.min(4, Number(parsed.complimentCount) || 0)),
        gaveGoodRequest: Boolean(parsed.gaveGoodRequest),
      });
    } catch (err) {
      const errText = err instanceof Error ? err.message : String(err);
      const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(errText);
      if (isQuota) {
        markModelRateLimited("gemini-3.5-flash-lite", errText);
      }
      res.json({
        transcript: "",
        gaveTimerOrBooks: false,
        complimentCount: 0,
        gaveGoodRequest: false,
        rateLimited: isQuota,
      });
    }
  });

  const ttsCacheDir = "/tmp/cheder_tts_cache_v3";
  try {
    fs.mkdirSync(ttsCacheDir, { recursive: true });
  } catch {}
  const ttsCache = new Map<string, string>();
  const modelCooldownUntil: Record<string, number> = {
    "gemini-3.8-flash-tts": 0,
    "gemini-3.8-flash-lite-tts": 0,
  };

  app.post("/api/coach/tts", async (req, res) => {
    try {
      const { text, role = "student", studentId } = req.body as {
        text?: string;
        role?: "student" | "coach";
        studentId?: string;
      };

      if (!text || !text.trim()) {
        res.status(400).json({ error: "נדרש טקסט להשמעה קולית." });
        return;
      }

      const cleanText = sanitizeHebrewForSpeech(text).slice(0, 320);
      if (!cleanText) {
        res.json({ fallbackToBrowserSpeech: true });
        return;
      }

      const cacheKey = `${role}::${studentId || "default"}::${cleanText}`;
      const cachedMem = ttsCache.get(cacheKey);
      if (cachedMem) {
        res.json({ audioBase64: cachedMem, mimeType: "audio/wav", cached: true });
        return;
      }

      const hashKey = crypto.createHash("sha1").update(cacheKey).digest("hex");
      const diskPath = path.join(ttsCacheDir, `${hashKey}.b64`);
      if (fs.existsSync(diskPath)) {
        try {
          const cachedDisk = fs.readFileSync(diskPath, "utf8");
          if (cachedDisk.length > 100) {
            ttsCache.set(cacheKey, cachedDisk);
            res.json({ audioBase64: cachedDisk, mimeType: "audio/wav", cached: true });
            return;
          }
        } catch {}
      }

      if (!process.env.GEMINI_API_KEY) {
        res.json({ fallbackToBrowserSpeech: true });
        return;
      }

      const candidateModels =
        role === "student"
          ? ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]
          : ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];

      const availableModels = candidateModels.filter(
        (m) => Date.now() >= (modelCooldownUntil[m] || 0)
      );

      if (availableModels.length === 0) {
        res.json({ fallbackToBrowserSpeech: true });
        return;
      }

      const boyVoices = ["Kore", "Zephyr"];
      let hash = 0;
      if (studentId) {
        for (let i = 0; i < studentId.length; i++) hash = (hash * 31 + studentId.charCodeAt(i)) | 0;
      }

      const style =
        role === "student"
          ? "Preteen 10-year-old Israeli Grade 5 schoolboy (ילד בן 10-11 בכיתה ה׳), natural clear boyish voice — neither a deep adult man nor a high toddler/baby voice, natural modern Israeli Hebrew pronunciation with accurate milra/mil'el stress."
          : "Warm, encouraging veteran Israeli male educational mentor speaking clear, natural modern Israeli Hebrew with authoritative yet friendly warmth.";

      const voiceName =
        role === "student" ? boyVoices[Math.abs(hash) % boyVoices.length] : "Charon";

      for (const model of availableModels) {
        try {
          const response = await ttsAi.models.generateContent({
            model,
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: cleanText,
                    speechMetadata: { style },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          });

          const base64Audio =
            response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

          if (base64Audio) {
            if (ttsCache.size >= 100) {
              const firstKey = ttsCache.keys().next().value;
              if (firstKey) ttsCache.delete(firstKey);
            }
            ttsCache.set(cacheKey, base64Audio);
            try {
              fs.writeFileSync(diskPath, base64Audio, "utf8");
            } catch {}
            res.json({ audioBase64: base64Audio, mimeType: "audio/wav", model });
            return;
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
          if (isQuota) {
            const isDailyQuota = /PerDay|Daily/i.test(msg);
            modelCooldownUntil[model] = Date.now() + (isDailyQuota ? 30 * 60 * 1000 : 65 * 1000);
            console.warn(`TTS model ${model} quota reached; trying next model or fallback.`);
          } else {
            console.warn(`TTS model ${model} failed:`, msg);
          }
        }
      }

      res.json({ fallbackToBrowserSpeech: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "שגיאה ביצירת השמע.";
      console.warn("TTS unavailable, falling back to browser speech:", message);
      res.json({ fallbackToBrowserSpeech: true });
    }
  });

  app.use(
    "/assets/aistudio",
    express.static(path.resolve(__dirname, "public/assets/aistudio"))
  );

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`מאמן החדר פועל בכתובת http://0.0.0.0:${port}`);
  });
}

startServer();
