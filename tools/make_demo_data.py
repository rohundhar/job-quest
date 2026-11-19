#!/usr/bin/env python3
"""
Generate the Job Quest demo dataset.

The public GitHub Pages demo must not contain real job listings, so this script
builds a set of entirely fictional postings in exactly the same 26-column shape
as the real `postings.csv` / `postings_overflow.csv`.

    python3 tools/make_demo_data.py

Writes three files, all committed to the repo:

    demo_data/postings.demo.csv            40 rows, the "ranked" roster
    demo_data/postings_overflow.demo.csv   20 rows, the "overflow" roster
    tracker/demo/jobs.json                 what the static browser build loads

`tracker/demo/jobs.json` is shaped exactly like the `/api/jobs` response from
serve.py -- {"jobs": [...], "meta": {...}} with the synthetic `_key` / `_source`
fields already injected -- so the front end needs no special-case parsing.

Every demo posting deliberately has an EMPTY `Job Posting URL` and
`Application URL`. That is what makes the tracker show its "no posting
available - this is demo data" popup. Real data always has both URLs filled, so
that popup can never appear when you run Job Quest locally on your own CSVs.

The scores are written against a fictional demo candidate: an MBA plus MS in
computer science, who founded a small consumer health app, led engineering at a
Series B startup, and is looking for product / AI roles in NYC or remote.

Output is deterministic (fixed seed), so re-running this produces no git diff.
Standard library only.
"""

import calendar
import csv
import json
import os
import random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEMO_DIR = os.path.join(ROOT, "demo_data")
WEB_DEMO_DIR = os.path.join(ROOT, "tracker", "demo")

SEED = 20261118

# Same column order as job_pipeline/build_outputs.py COLUMNS, straight apostrophe.
COLUMNS = [
    "Rank", "Job Name", "Company", "Location", "Work Mode", "Locations Listed",
    "Overall Ranking", "My Interest Score", "Their Fit Score",
    "Summary", "Why It's a Good Fit", "How to Improve Fit", "Compensation",
    "Interview Question 1", "Interview Question 2", "Interview Question 3",
    "Seniority", "Department", "Date Posted", "First Seen", "New This Week",
    "Job Posting URL", "Application URL", "Analysis Status", "Last Analyzed", "Job Key",
]

N_ANALYZED = 45
N_UNANALYZED = 15
N_RANKED_FILE = 40          # rows that land in postings.demo.csv
NOT_ANALYZED = "Not analyzed yet (lower pre-screen score)"

# --------------------------------------------------------------------------
# Fictional companies. (name, slug, industry, product blurb)
# --------------------------------------------------------------------------
COMPANIES = [
    ("Lumen Labs",      "lumenlabs",   "ai_infra",   "an evaluation and observability layer for LLM applications"),
    ("Northwind AI",    "northwindai", "ai_infra",   "a retrieval platform that keeps enterprise answers grounded in source documents"),
    ("Tessellate",      "tessellate",  "devtools",   "a build cache and CI accelerator for large monorepos"),
    ("Harborline",      "harborline",  "fintech",    "treasury and cash-flow software for mid-market finance teams"),
    ("Clearwater Bio",  "clearwater",  "healthtech", "a care-navigation app that routes patients to in-network specialists"),
    ("Verdigris Power", "verdigris",   "climate",    "forecasting software that helps grid operators absorb more renewables"),
    ("Pinebox",         "pinebox",     "consumer",   "a subscription app that turns household receipts into a running budget"),
    ("Switchyard",      "switchyard",  "marketplace","a freight marketplace matching regional carriers with shippers"),
    ("Bastion Point",   "bastionpoint","security",   "runtime detection for container workloads"),
    ("Quarrystone",     "quarrystone", "data",       "a semantic layer that keeps BI metrics consistent across tools"),
    ("Alder & Finch",   "alderfinch",  "fintech",    "an underwriting workbench for commercial insurance brokers"),
    ("Meridian Health", "meridianhl",  "healthtech", "remote monitoring for post-surgical recovery"),
    ("Kestrel Robotics","kestrel",     "robotics",   "autonomous pallet movers for warehouse floors"),
    ("Opalstack",       "opalstack",   "devtools",   "preview environments that spin up per pull request"),
    ("Fernway",         "fernway",     "consumer",   "a travel app that rebooks you automatically when a flight breaks"),
    ("Ironvale",        "ironvale",    "security",   "identity governance for companies with too many SaaS seats"),
    ("Blue Marten",     "bluemarten",  "climate",    "measurement and reporting for corporate carbon inventories"),
    ("Sableridge",      "sableridge",  "data",       "change-data-capture pipelines that do not fall over at scale"),
    ("Tideglass",       "tideglass",   "ai_infra",   "a fine-tuning service for teams without an ML platform group"),
    ("Hollowbrook",     "hollowbrook", "marketplace","a booking platform for independent medical practices"),
    ("Camber Street",   "camberst",    "fintech",    "payouts infrastructure for marketplaces paying thousands of sellers"),
    ("Juniper Grove",   "junipergrove","healthtech", "a behavioral-health platform pairing therapists with measurement-based care"),
    ("Arclight Systems","arclight",    "robotics",   "perception software for inspection drones"),
    ("Pale Fox",        "palefox",     "consumer",   "a reading app that turns long articles into daily audio"),
    ("Granitewave",     "granitewave", "devtools",   "a feature-flag and experimentation service"),
    ("Westmere",        "westmere",    "data",       "a warehouse-native customer data platform"),
    ("Cobaltine",       "cobaltine",   "security",   "secrets management that developers do not route around"),
    ("Thistledown",     "thistledown", "climate",    "heat-pump financing and installer software"),
    ("Orchard Yard",    "orchardyard", "marketplace","a wholesale marketplace for specialty food producers"),
    ("Silverpine",      "silverpine",  "ai_infra",   "an agent orchestration framework with human-in-the-loop review"),
]

ROLES = {
    "ai_infra": [
        ("Product Manager, Evaluation", "Product", "Mid"),
        ("Senior Product Manager, Platform", "Product", "Senior"),
        ("AI Solutions Architect", "Solutions / Forward Deployed", "Mid"),
        ("Technical Program Manager, Model Ops", "Technology", "Senior"),
        ("Product Manager, Developer Experience", "Product", "Mid"),
    ],
    "devtools": [
        ("Product Manager, Developer Platform", "Product", "Mid"),
        ("Senior Product Manager, CI", "Product", "Senior"),
        ("Developer Advocate", "Marketing / Developer Relations", "Mid"),
        ("Engineering Manager, Platform", "Technology", "Senior"),
    ],
    "fintech": [
        ("Product Manager, Payments", "Product", "Mid"),
        ("Senior Product Manager, Risk", "Product", "Senior"),
        ("Business Operations Lead", "Operations / Strategy", "Mid"),
        ("Product Manager, Ledger", "Product", "Mid"),
        ("Director of Product", "Product", "Director"),
    ],
    "healthtech": [
        ("Product Manager, Patient Experience", "Product", "Mid"),
        ("Senior Product Manager, Clinical Workflow", "Product", "Senior"),
        ("Growth Product Manager", "Product / Growth", "Mid"),
        ("Strategy & Operations Manager", "Operations / Strategy", "Mid"),
    ],
    "climate": [
        ("Product Manager, Forecasting", "Product", "Mid"),
        ("Senior Product Manager, Reporting", "Product", "Senior"),
        ("Partnerships Lead", "Business Development", "Senior"),
        ("Product Manager, Installer Tools", "Product", "Mid"),
    ],
    "consumer": [
        ("Product Manager, Growth", "Product / Growth", "Mid"),
        ("Senior Product Manager, Retention", "Product", "Senior"),
        ("Product Manager, Monetization", "Product", "Mid"),
        ("Head of Product", "Product", "Director"),
    ],
    "marketplace": [
        ("Product Manager, Supply", "Product", "Mid"),
        ("Senior Product Manager, Marketplace Health", "Product", "Senior"),
        ("Category Operations Manager", "Operations / Strategy", "Mid"),
        ("Product Manager, Demand", "Product", "Mid"),
    ],
    "security": [
        ("Product Manager, Detection", "Product", "Mid"),
        ("Senior Product Manager, Identity", "Product", "Senior"),
        ("Technical Product Manager, Integrations", "Product", "Mid"),
    ],
    "data": [
        ("Product Manager, Pipelines", "Product", "Mid"),
        ("Senior Product Manager, Semantic Layer", "Product", "Senior"),
        ("Analytics Lead", "Data / Analytics", "Senior"),
        ("Product Manager, Governance", "Product", "Mid"),
    ],
    "robotics": [
        ("Product Manager, Autonomy", "Product", "Mid"),
        ("Technical Program Manager, Deployment", "Technology", "Senior"),
        ("Field Operations Lead", "Operations / Strategy", "Mid"),
    ],
}

SUMMARY_TEMPLATES = {
    "ai_infra": [
        "{title} at {company}, which builds {product}. You would own the roadmap for how teams measure whether their models actually improved, working between research, platform engineering and design-partner customers.",
        "{title} on the platform team at {company} ({product}). The role covers scoping with enterprise design partners, defining the evaluation surface, and deciding what graduates from prototype to supported product.",
        "{company} builds {product}, and this {title} role owns the part of the stack customers touch first. Expect heavy customer exposure, fast iteration, and ownership of a metric rather than a feature list.",
    ],
    "devtools": [
        "{title} at {company}, the team behind {product}. You would be the voice of the developer inside the company, turning noisy feedback into a roadmap engineers can commit to.",
        "{company} makes {product}. This {title} role owns adoption: the first-run experience, the docs that unblock people, and the slow work of removing reasons teams churn.",
        "{title} role at {company} ({product}). Strong bias toward people who have shipped developer-facing products and can read a stack trace without a translator.",
    ],
    "fintech": [
        "{title} at {company}, which sells {product}. The work is equal parts product and domain: reconciliation edge cases, auditability, and the kind of correctness bugs that cost real money.",
        "{company} provides {product}. This {title} role owns a revenue-critical surface, partnering with compliance and finance to ship changes that survive an audit.",
        "{title} at {company} ({product}). You would own the roadmap end to end, from pricing experiments to the controls that keep regulators comfortable.",
    ],
    "healthtech": [
        "{title} at {company}, which runs {product}. The role balances patient experience against clinical reality, with outcomes measured in adherence and completed care, not clicks.",
        "{company} operates {product}. This {title} role sits between clinicians and engineering, owning the workflow that providers live in all day.",
        "{title} at {company} ({product}). Expect to defend tradeoffs to clinical leadership and to care about measurement as much as design.",
    ],
    "climate": [
        "{title} at {company}, which builds {product}. The role turns a genuinely hard modeling problem into something an operator can act on during a bad week.",
        "{company} builds {product}. This {title} role owns how customers understand and trust the numbers, which is mostly a product problem rather than a modeling one.",
        "{title} at {company} ({product}). Mission-driven team, long sales cycles, and customers who will tell you exactly what is wrong with your dashboard.",
    ],
    "consumer": [
        "{title} at {company}, maker of {product}. Metric ownership is explicit here: you get a funnel, a budget for experiments, and a quarterly number to move.",
        "{company} builds {product}. This {title} role owns the loop between acquisition and habit, with weekly experiment reviews and real latitude to kill features.",
        "{title} at {company} ({product}). Small team, direct access to users, and a roadmap that changes when the data says it should.",
    ],
    "marketplace": [
        "{title} at {company}, which runs {product}. Classic two-sided problem: you own one side of the market and have to grow it without breaking liquidity on the other.",
        "{company} operates {product}. This {title} role owns matching quality and the operational levers behind it, in close partnership with the ops team.",
        "{title} at {company} ({product}). The interesting work is in the unglamorous middle, where supply quality and demand expectations keep failing to meet.",
    ],
    "security": [
        "{title} at {company}, which ships {product}. You would own a detection surface where false positives are as costly as misses, and buyers are skeptical by training.",
        "{company} builds {product}. This {title} role owns the roadmap for a product whose users are security engineers, which raises the bar on precision and explainability.",
        "{title} at {company} ({product}). Expect deep technical conversations with practitioners and a roadmap shaped by incident retrospectives.",
    ],
    "data": [
        "{title} at {company}, which builds {product}. The role owns correctness and trust: when the numbers disagree, you are the person who has to explain why.",
        "{company} provides {product}. This {title} role works with data platform teams at customers, translating their governance pain into a product surface.",
        "{title} at {company} ({product}). Strong fit for someone who has owned data infrastructure and can hold their own in a schema design review.",
    ],
    "robotics": [
        "{title} at {company}, which builds {product}. Hardware timelines, real deployment sites, and a feedback loop measured in site visits rather than dashboards.",
        "{company} makes {product}. This {title} role coordinates autonomy, hardware and field ops to get units working reliably in customer facilities.",
        "{title} at {company} ({product}). The job is mostly sequencing and tradeoffs: what has to be true before the next site goes live.",
    ],
}

FIT_POOL = {
    "ai_infra": [
        "MS in computer science plus hands-on LLM evaluation work matches the technical bar",
        "Built and shipped an agent prototype end to end, which is the exact artifact this team screens for",
        "Comfortable reading model output and arguing about metrics, not just writing specs",
        "Prior platform PM work maps to the internal-customer dynamic here",
        "Design-partner experience translates well to their enterprise motion",
        "Lacks production ML platform ownership at scale",
    ],
    "devtools": [
        "Engineering lead background means credibility with the developers who use this",
        "Has shipped developer-facing docs and onboarding that measurably moved adoption",
        "CI and build-system familiarity from the monorepo migration",
        "Comfortable in a terminal, which shortens the ramp considerably",
        "Community-building experience fits their bottom-up adoption model",
        "Has not run a developer-relations function at this scale",
    ],
    "fintech": [
        "Owned a payments integration previously, including the reconciliation cleanup afterward",
        "Finance fluency from the MBA shortens the domain ramp",
        "Comfortable with compliance partners rather than treating them as a blocker",
        "Track record of shipping on a revenue-critical surface without incidents",
        "Strong analytical profile for a role that lives in ledgers and edge cases",
        "No direct regulated-entity or licensing experience",
    ],
    "healthtech": [
        "Founded a consumer health app, which gives real patient-experience credibility",
        "Retention and adherence work maps directly to their outcome metrics",
        "Has shipped against clinical review cycles before",
        "Comfortable defending tradeoffs to clinical leadership",
        "Measurement-first instinct matches how this team evaluates success",
        "Lacks provider-side enterprise sales exposure",
    ],
    "climate": [
        "Genuine mission alignment, which matters for a long sales cycle",
        "Forecasting and data-product experience fits the core surface",
        "Has turned model output into something non-technical operators trust",
        "Comfortable with enterprise buyers who need auditability",
        "Technical depth to hold a conversation with the modeling team",
        "No energy-market or utility domain background yet",
    ],
    "consumer": [
        "Owned a growth funnel with a quarterly number, which is how this role is scoped",
        "Experiment design and statistics are a strength, not a gap",
        "Founder background means comfort shipping without much scaffolding",
        "Retention work is the closest thing to this role's actual mandate",
        "Has killed features based on data rather than defending them",
        "Less experience with paid acquisition at meaningful spend",
    ],
    "marketplace": [
        "Has worked a two-sided supply problem before and knows the failure modes",
        "Operations partnership experience fits how this team is structured",
        "Analytical depth for liquidity and matching-quality questions",
        "Comfortable with the unglamorous ops work the role actually requires",
        "Founder background fits the scrappy supply-acquisition motion",
        "No category-management experience in this vertical",
    ],
    "security": [
        "Technical background deep enough to earn practitioner trust",
        "Has shipped a detection or alerting surface where precision mattered",
        "Comfortable with skeptical, highly technical buyers",
        "Understands the false-positive cost curve this product lives on",
        "Incident-response exposure from the platform engineering role",
        "Not a security specialist by training, which this team may weigh",
    ],
    "data": [
        "Owned data infrastructure directly, so the problem space is familiar",
        "Can hold their own in a schema and modeling review",
        "Has dealt with the metric-disagreement problem this product solves",
        "Platform PM experience maps to the internal-customer dynamic",
        "Analytical rigor suits a product judged on correctness",
        "Has not sold into central data-governance functions before",
    ],
    "robotics": [
        "Comfortable with hardware timelines and the sequencing they force",
        "Technical program management experience fits the cross-functional load",
        "Has run deployments with real field-ops dependencies",
        "Systems thinking suits an autonomy roadmap with hard constraints",
        "Willing to spend time on site, which this team values highly",
        "No prior robotics or industrial automation background",
    ],
}

IMPROVE_POOL = {
    "ai_infra": [
        "Ship a small public eval harness and write up what it caught",
        "Lead with a concrete agent you built and the metric it moved",
        "Learn their design-partner names and reference the public case studies",
        "Prepare a crisp opinion on where evaluation tooling is still broken",
    ],
    "devtools": [
        "Publish a teardown of their onboarding with three specific fixes",
        "Contribute a documentation or SDK patch before applying",
        "Lead with adoption numbers from a developer product you owned",
        "Have a point of view on their pricing and self-serve funnel",
    ],
    "fintech": [
        "Prepare a reconciliation edge case you caught and how you fixed it",
        "Brush up on the specific regulatory regime this product touches",
        "Lead with revenue impact rather than feature delivery",
        "Have an opinion on build-versus-buy for the ledger layer",
    ],
    "healthtech": [
        "Frame the health app work in outcome terms, not download counts",
        "Prepare for questions about working inside clinical review cycles",
        "Learn the reimbursement model behind this product",
        "Lead with an adherence or completion metric you moved",
    ],
    "climate": [
        "Read their public methodology and come with one sharp question",
        "Prepare a view on how to make forecast uncertainty legible to operators",
        "Lead with a data product that non-technical users actually trusted",
        "Learn the basics of the market structure they sell into",
    ],
    "consumer": [
        "Bring a funnel teardown of their own app with prioritized bets",
        "Lead with a retention curve you bent and how you did it",
        "Prepare a monetization experiment you would run in week one",
        "Have a clear story about a feature you killed and why",
    ],
    "marketplace": [
        "Prepare a supply-acquisition plan for one of their weak categories",
        "Lead with a liquidity or match-rate metric you owned",
        "Learn where their current marketplace leaks and name it",
        "Have a view on how much ops to automate versus staff",
    ],
    "security": [
        "Build familiarity with the detection tooling practitioners already use",
        "Prepare a view on tuning false positives without missing real events",
        "Lead with the most technical thing you have shipped",
        "Read a few public incident writeups in their space",
    ],
    "data": [
        "Prepare a concrete story about resolving conflicting metric definitions",
        "Lead with data infrastructure you owned, not analytics you consumed",
        "Learn how their semantic layer compares to the obvious alternatives",
        "Have an opinion on governance that is not just more process",
    ],
    "robotics": [
        "Prepare a deployment sequencing plan with explicit preconditions",
        "Lead with a cross-functional launch you unblocked",
        "Learn the unit economics of their current deployments",
        "Be specific about your willingness to travel to sites",
    ],
}

QUESTION_POOL = {
    "ai_infra": [
        "A design partner says the model got worse after an upgrade but cannot show you why. How do you investigate?",
        "How would you decide what belongs in an evaluation product versus a customer's own test suite?",
        "Walk us through scoping an agent pilot where success is not yet defined.",
        "How do you tell a research team their improvement does not matter to customers?",
        "What is the first metric you would instrument for a new evaluation surface?",
    ],
    "devtools": [
        "Developers love the product but adoption stalls after week one. How do you diagnose that?",
        "How do you prioritize between a loud enterprise request and a quiet self-serve problem?",
        "Walk us through a developer product you shipped and what you got wrong.",
        "How would you measure whether our documentation is working?",
        "When is it right to break backward compatibility?",
    ],
    "fintech": [
        "A reconciliation bug has been under-reporting balances for two weeks. Walk us through your response.",
        "How do you ship quickly on a surface where mistakes move real money?",
        "How would you work with compliance without letting the roadmap stall?",
        "Walk us through a pricing change you owned and its second-order effects.",
        "How do you decide whether to build or buy a ledger?",
    ],
    "healthtech": [
        "Clinicians say a workflow change saves time; patients say it is confusing. How do you resolve that?",
        "How would you measure success for a care-navigation feature?",
        "Walk us through shipping something that needed clinical sign-off.",
        "A feature improves engagement but not health outcomes. Do you keep it?",
        "How do you balance patient experience against documentation burden?",
    ],
    "climate": [
        "An operator does not trust your forecast during a critical week. What do you change?",
        "How do you make model uncertainty useful rather than alarming?",
        "Walk us through a long enterprise sales cycle you supported.",
        "How would you prioritize accuracy against explainability here?",
        "What would you measure to know the product is actually reducing emissions?",
    ],
    "consumer": [
        "Retention drops at day seven. What are your first three hypotheses?",
        "How do you design a monetization experiment that does not damage trust?",
        "Walk us through a feature you killed and how you made that call.",
        "How would you grow this product without paid acquisition?",
        "What is the smallest experiment that would tell us something real?",
    ],
    "marketplace": [
        "Supply is growing but match rate is falling. What is happening?",
        "How do you decide which categories to open next?",
        "Walk us through a time ops and product disagreed and how it resolved.",
        "How would you fix a quality problem on the supply side without losing supply?",
        "What would you automate first in our current operational workflow?",
    ],
    "security": [
        "Your detection surface is generating too many false positives. Walk us through the fix.",
        "How do you earn credibility with security engineers who distrust vendors?",
        "Walk us through a technical product decision you had to defend.",
        "How would you prioritize coverage against precision?",
        "What would you do after a customer missed a real incident using our product?",
    ],
    "data": [
        "Two teams report different revenue numbers from the same warehouse. How do you fix it structurally?",
        "How do you make governance something teams want rather than route around?",
        "Walk us through a data migration you owned.",
        "How would you decide what belongs in the semantic layer?",
        "What is your approach to deprecating a widely used metric?",
    ],
    "robotics": [
        "A deployment is two weeks out and autonomy is not ready. What do you do?",
        "How do you sequence a roadmap with hardware dependencies?",
        "Walk us through a cross-functional launch you coordinated.",
        "How would you decide when a site is ready to go live?",
        "What would you measure to know a deployment is actually working?",
    ],
}

COMP_BANDS = [
    "$150K to $190K", "$160K to $200K; offers equity", "$170K to $210K",
    "$180K to $230K; offers equity", "$190K to $240K", "$200K to $250K; offers equity",
    "$210K to $265K", "$145K to $180K; offers equity", "$220K to $280K; offers equity",
    "Not listed", "",
]

LOCATION_CHOICES = ["NYC", "NYC", "NYC", "US Remote"]
WORK_MODES = ["On-site", "Hybrid", "Remote", "Remote-friendly", "Not specified"]
NYC_LOCATION_LISTS = [
    "New York, NY",
    "New York, NY; San Francisco, CA",
    "Brooklyn, NY",
    "New York, NY / Boston, MA",
    "New York, NY; Remote (US)",
]
REMOTE_LOCATION_LISTS = [
    "Remote (US)",
    "Remote - United States",
    "Remote (US); New York, NY",
    "Anywhere in the US",
]

POSTED_DATES = [
    "2026-09-15", "2026-09-28", "2026-10-02", "2026-10-09", "2026-10-14",
    "2026-10-21", "2026-10-27", "2026-11-03", "2026-11-06", "2026-11-10",
    "2026-11-12", "2026-11-14",
]
FIRST_SEEN = "2026-11-16"
LAST_ANALYZED = "2026-11-16"
# Fixed mtime for the meta block the help modal renders, so output stays byte-stable.
MODIFIED_EPOCH = calendar.timegm((2026, 11, 16, 0, 0, 0))
NEW_THIS_WEEK_CUTOFF = "2026-11-10"   # posted on/after this -> "Yes"


def join_bullets(items):
    return " • ".join(items)


def build_rows():
    rnd = random.Random(SEED)

    # Build a pool of (company, role) pairs, up to 3 roles per company, then
    # shuffle and trim. Companies end up posting 1-3 roles, like real boards.
    pairs = []
    for name, slug, industry, product in COMPANIES:
        roles = ROLES[industry][:]
        rnd.shuffle(roles)
        for role in roles[:3]:
            pairs.append((name, slug, industry, product, role))

    rnd.shuffle(pairs)
    total = N_ANALYZED + N_UNANALYZED
    if len(pairs) < total:
        raise SystemExit("! only %d company/role pairs available, need %d" % (len(pairs), total))
    pairs = pairs[:total]

    analyzed_pairs = pairs[:N_ANALYZED]
    unanalyzed_pairs = pairs[N_ANALYZED:]

    def base_fields(pair, idx):
        name, slug, industry, product, (title, dept, seniority) = pair
        location = rnd.choice(LOCATION_CHOICES)
        if location == "US Remote":
            mode = rnd.choice(["Remote", "Remote-friendly", "Not specified"])
            locations_listed = rnd.choice(REMOTE_LOCATION_LISTS)
        else:
            mode = rnd.choice(WORK_MODES)
            locations_listed = rnd.choice(NYC_LOCATION_LISTS)
        posted = rnd.choice(POSTED_DATES)
        return {
            "Job Name": title,
            "Company": name,
            "Location": location,
            "Work Mode": mode,
            "Locations Listed": locations_listed,
            "Department": dept,
            "Date Posted": posted,
            "First Seen": FIRST_SEEN,
            "New This Week": "Yes" if posted >= NEW_THIS_WEEK_CUTOFF else "",
            # Deliberately empty: this is what triggers the demo popup.
            "Job Posting URL": "",
            "Application URL": "",
            "Job Key": "demo:%s:%04d" % (slug, idx),
            "_industry": industry,
            "_product": product,
            "_seniority": seniority,
        }

    analyzed = []
    for i, pair in enumerate(analyzed_pairs, start=1):
        row = base_fields(pair, i)
        industry = row.pop("_industry")
        product = row.pop("_product")
        seniority = row.pop("_seniority")

        interest = rnd.randint(55, 95)
        fit = rnd.randint(45, 92)
        overall = round(0.75 * interest + 0.25 * fit, 1)

        fit_bullets = rnd.sample(FIT_POOL[industry], rnd.randint(3, 4))
        improve_bullets = rnd.sample(IMPROVE_POOL[industry], rnd.randint(2, 3))
        questions = rnd.sample(QUESTION_POOL[industry], 3)

        row.update({
            "Overall Ranking": ("%.1f" % overall),
            "My Interest Score": str(interest),
            "Their Fit Score": str(fit),
            "Summary": rnd.choice(SUMMARY_TEMPLATES[industry]).format(
                title=row["Job Name"], company=row["Company"], product=product),
            "Why It's a Good Fit": join_bullets(fit_bullets),
            "How to Improve Fit": join_bullets(improve_bullets),
            "Compensation": rnd.choice(COMP_BANDS),
            "Interview Question 1": questions[0],
            "Interview Question 2": questions[1],
            "Interview Question 3": questions[2],
            "Seniority": seniority,
            "Analysis Status": "Analyzed",
            "Last Analyzed": LAST_ANALYZED,
            "_overall": overall,
        })
        analyzed.append(row)

    # Highest overall first, exactly like build_outputs.py.
    analyzed.sort(key=lambda r: r["_overall"], reverse=True)
    for r in analyzed:
        r.pop("_overall")

    # Unanalyzed rows: sparse, mirroring the real overflow file.
    unanalyzed = []
    for i, pair in enumerate(unanalyzed_pairs, start=N_ANALYZED + 1):
        row = base_fields(pair, i)
        row.pop("_industry")
        row.pop("_product")
        row.pop("_seniority")
        row.update({
            "Overall Ranking": "", "My Interest Score": "", "Their Fit Score": "",
            "Summary": "", "Why It's a Good Fit": "", "How to Improve Fit": "",
            "Compensation": "", "Interview Question 1": "", "Interview Question 2": "",
            "Interview Question 3": "", "Seniority": "",
            "Analysis Status": NOT_ANALYZED, "Last Analyzed": "",
        })
        unanalyzed.append(row)

    rows = analyzed + unanalyzed
    for n, row in enumerate(rows, start=1):
        row["Rank"] = str(n)
    return rows


def write_csv(path, rows):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=COLUMNS, extrasaction="ignore")
        w.writeheader()
        for row in rows:
            w.writerow({c: row.get(c, "") for c in COLUMNS})


def write_jobs_json(path, ranked, overflow):
    """Mirror the /api/jobs response from serve.py exactly."""
    jobs = []
    for rows, source in ((ranked, "ranked"), (overflow, "overflow")):
        for row in rows:
            out = {c: row.get(c, "") for c in COLUMNS}
            out["_key"] = out["Job Key"]
            out["_source"] = source
            jobs.append(out)
    payload = {
        "jobs": jobs,
        "meta": {
            "files": [
                {"name": "postings.demo.csv", "source": "ranked",
                 "count": len(ranked), "modified": MODIFIED_EPOCH},
                {"name": "postings_overflow.demo.csv", "source": "overflow",
                 "count": len(overflow), "modified": MODIFIED_EPOCH},
            ],
            "missing": [],
            "demo": True,
        },
    }
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1, ensure_ascii=False, sort_keys=False)
        fh.write("\n")


def main():
    rows = build_rows()
    ranked, overflow = rows[:N_RANKED_FILE], rows[N_RANKED_FILE:]

    ranked_csv = os.path.join(DEMO_DIR, "postings.demo.csv")
    overflow_csv = os.path.join(DEMO_DIR, "postings_overflow.demo.csv")
    jobs_json = os.path.join(WEB_DEMO_DIR, "jobs.json")

    write_csv(ranked_csv, ranked)
    write_csv(overflow_csv, overflow)
    write_jobs_json(jobs_json, ranked, overflow)

    print("  wrote %-42s %d rows" % ("demo_data/postings.demo.csv", len(ranked)))
    print("  wrote %-42s %d rows" % ("demo_data/postings_overflow.demo.csv", len(overflow)))
    print("  wrote %-42s %d jobs" % ("tracker/demo/jobs.json", len(rows)))
    analyzed = sum(1 for r in rows if r["Analysis Status"] == "Analyzed")
    print("  %d analyzed, %d not analyzed, all with empty apply URLs" % (analyzed, len(rows) - analyzed))


if __name__ == "__main__":
    main()
