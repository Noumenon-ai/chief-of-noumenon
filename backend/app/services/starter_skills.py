"""Bundled instructions, authored here. Reading the catalog never saves or runs a skill."""

from dataclasses import asdict, dataclass

from app.services import agent_skills as skills


@dataclass(frozen=True)
class Starter:
    name: str
    title: str
    description: str
    body: str


_EN = (
    ("summarize", "Summarize", "Pull out the main points without losing what matters.",
     "Use for a shorter account of supplied material.", "Read the whole source; identify its main point, supporting facts and open questions.", "Write a brief summary in the requested format. Keep important qualifications and distinguish facts from claims."),
    ("editor", "Editor", "Make a draft clearer while keeping its meaning and voice.",
     "Use when the owner supplies a draft to improve.", "Identify the audience and purpose; tighten sentences, fix errors and arrange ideas in a useful order.", "Return the edited draft and note meaningful changes. Preserve facts and the writer's voice; flag unsupported claims."),
    ("explain", "Explain", "Make an unfamiliar idea understandable with a concrete example.",
     "Use when the owner wants to understand a topic.", "Start with the central idea in plain words, define needed terms and work through one example.", "Separate established facts from uncertainty. Check that the example fits and end with a short recap."),
    ("step-by-step", "Step by step", "Turn a task into small steps with clear checks.",
     "Use when the owner needs a practical route through a task.", "State the starting requirements, break the task into ordered steps and give a check after each important step.", "Keep each step doable and explain what to do if a check fails. Mark steps that change or send anything for owner approval."),
    ("pressure-test", "Pressure test", "Find weak assumptions in a plan and ways to test them.",
     "Use to review a proposal before the owner commits to it.", "Restate the aim, identify assumptions and consider plausible failure cases and opposing evidence.", "Rank the main risks and propose small tests. Be fair, distinguish evidence from guesses and avoid inventing objections."),
    ("humanize", "Natural voice", "Make writing sound natural without inventing personal details.",
     "Use to revise stiff or repetitive writing.", "Follow the owner's tone samples, vary sentence length and replace vague phrases with concrete language.", "Keep the original meaning and facts. Do not invent experiences, quotes or feelings; return a draft for review."),
    ("extra-helpful", "Extra helpful", "Finish the request with useful checks and one relevant next step.",
     "Use when the owner wants a thorough answer to a defined request.", "Answer the request first, check likely gaps and offer one useful next step within its scope.", "Keep extras relevant and clearly optional. State uncertainties and verify details against the supplied sources."),
    ("skill-maker", "Skill maker", "Turn a repeatable task into a skill the owner can review.",
     "Use when a successful task should become reusable instructions.", "Draft a valid lowercase dashed name, a one-line description and numbered instructions covering inputs, steps, checks and approval boundaries.", "Remove private details, keep the scope narrow and suggest a second input to test. Present the draft for review before saving."),
)
_HE = (
    ("summarize", "סיכום", "להוציא את העיקר בלי לאבד פרטים חשובים.",
     "מתאים כשרוצים גרסה קצרה של חומר שנמסר.", "קראו את המקור כולו; זהו את הרעיון המרכזי, העובדות התומכות והשאלות הפתוחות.", "כתבו סיכום קצר במבנה המבוקש. שמרו על הסתייגויות חשובות והבחינו בין עובדות לטענות."),
    ("editor", "עריכה", "לחדד טיוטה תוך שמירה על המשמעות והקול שלה.",
     "מתאים כשיש טיוטה שרוצים לשפר.", "זהו את הקהל והמטרה; קצרו משפטים, תקנו שגיאות וסדרו את הרעיונות בסדר מועיל.", "החזירו טיוטה ערוכה וציינו שינויים מהותיים. שמרו על העובדות וקול הכותב וסמנו טענות ללא בסיס."),
    ("explain", "הסבר", "להבהיר רעיון לא מוכר בעזרת דוגמה מוחשית.",
     "מתאים כשרוצים להבין נושא.", "התחילו ברעיון המרכזי במילים פשוטות, הגדירו מושגים נחוצים והציגו דוגמה אחת בהדרגה.", "הפרידו בין עובדות מבוססות לאי ודאות. בדקו שהדוגמה מתאימה וסיימו בחזרה קצרה על העיקר."),
    ("step-by-step", "צעד אחר צעד", "לחלק משימה לצעדים קטנים עם בדיקות ברורות.",
     "מתאים כשצריך דרך מעשית לביצוע משימה.", "ציינו מה נדרש בהתחלה, חלקו את המשימה לצעדים מסודרים ותנו בדיקה אחרי כל צעד חשוב.", "ודאו שכל צעד אפשרי והסבירו מה לעשות אם בדיקה נכשלת. סמנו צעדים שמשנים או שולחים דבר כלשהו לאישור הבעלים."),
    ("pressure-test", "בחינה ביקורתית", "למצוא הנחות חלשות בתוכנית ודרכים לבדוק אותן.",
     "מתאים לבחינת הצעה לפני התחייבות אליה.", "נסחו את המטרה, זהו הנחות ובחנו תרחישי כשל סבירים וראיות מנוגדות.", "דרגו את הסיכונים העיקריים והציעו בדיקות קטנות. היו הוגנים, הפרידו ראיות מניחושים ואל תמציאו התנגדויות."),
    ("humanize", "קול טבעי", "לתת לכתיבה קול טבעי בלי להמציא פרטים אישיים.",
     "מתאים לשיפור כתיבה נוקשה או חזרתית.", "היעזרו בדוגמאות הסגנון של הבעלים, גוונו את אורך המשפטים והחליפו ניסוחים עמומים במילים מוחשיות.", "שמרו על המשמעות והעובדות. אל תמציאו חוויות, ציטוטים או רגשות; החזירו טיוטה לבדיקה."),
    ("extra-helpful", "עזרה נוספת", "להשלים את הבקשה עם בדיקות מועילות וצעד המשך רלוונטי אחד.",
     "מתאים כשרוצים תשובה יסודית לבקשה מוגדרת.", "ענו קודם על הבקשה, בדקו פערים צפויים והציעו צעד המשך מועיל אחד בתחום הבקשה.", "השאירו תוספות רלוונטיות וסמנו אותן כאפשרות. ציינו אי ודאות ואמתו פרטים מול המקורות שנמסרו."),
    ("skill-maker", "יצירת מיומנות", "להפוך משימה חוזרת למיומנות שאפשר לבדוק.",
     "מתאים כשרוצים להפוך משימה מוצלחת להוראות לשימוש חוזר.", "נסחו שם תקין באותיות אנגליות קטנות ומקפים, תיאור בשורה אחת והוראות ממוספרות הכוללות קלט, צעדים, בדיקות וגבולות אישור.", "הסירו פרטים פרטיים, שמרו על תחום מצומצם והציעו קלט נוסף לבדיקה. הציגו את הטיוטה לבדיקה לפני שמירה."),
)


def catalog(language: str = "en") -> list[dict[str, str]]:
    hebrew = language.lower().split("-")[0] == "he"
    check = ("בדקו עם הבעלים אם חסר מידע חיוני או אם נדרשת הרחבת התחום. בקשו אישור לפני שינוי או שליחה." if hebrew else
             "Check with the owner when essential input is missing or the scope must grow. Ask for approval before changing or sending anything.")
    return [asdict(Starter(name, title, description, "\n".join(f"{i}. {step}" for i, step in enumerate((*steps, check), 1))))
            for name, title, description, *steps in (_HE if hebrew else _EN)]


def add(agent_id: int, name: str, language: str = "en") -> skills.Skill:
    skills.check_name(name)
    starter = next((entry for entry in catalog(language) if entry["name"] == name), None)
    if starter is None:
        raise skills.SkillError(404, "starter_not_found", "No such starter skill.")
    return skills.write_skill(agent_id, name, starter["description"], starter["body"],
                              enabled=True, source=f"starter:{name}", create_only=True)
