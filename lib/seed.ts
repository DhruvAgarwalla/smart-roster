import type { Assignment, Brand, BrandProcess, Calendar, Config, Employee, Holiday, Roster } from "./types";
import { inIdOrder } from "./engine/demand";
import { generate } from "./engine/generate";

/*
 * Fictional sample data: 37 employees, 25 brands, 4 pods.
 * 20 brands (80%) have one owner. 14 of those run every day, so they need relief on the owner's weekly off.
 */
type Work = [process: string, load: number, opts?: Partial<Pick<BrandProcess, "calendar" | "minStaff" | "weekdayMin" | "windowStart" | "windowEnd">>];

const PODS = ["North", "East", "South", "West"];
const LEADS = ["Meera Kulkarni", "Arjun Nair", "Farah Shaikh", "Vikram Rao"];
const RELIEVERS = ["Nikhil Joshi", "Sana Mirza", "Rohan Pillai", "Tanvi Desai"];

// One owner, open daily: [brand, pod, calendar, owner, preferred weekly off, work]
const DAILY: [string, number, Calendar, string, number | null, Work[]][] = [
  ["Pebble & Pine", 0, "365", "Aditi Sharma", 0, [["cs", 55], ["acc", 25], ["ndr", 15]]],
  ["Mitti Skincare", 0, "365", "Karan Mehta", 0, [["cs", 60], ["acc", 30]]],
  ["Threadbare", 0, "NO_PH", "Pooja Iyer", 6, [["cs", 50], ["ndr", 40]]],
  ["Chai Theory", 0, "NO_PH", "Siddharth Bose", 1, [["cs", 55], ["acc", 20], ["ret", 20]]],
  ["Nomad Soles", 1, "365", "Ishita Verma", 0, [["cs", 60], ["ndr", 35]]],
  ["Bare Botanics", 1, "365", "Rahul Menon", 3, [["cs", 50], ["acc", 40]]],
  ["Kite & Co", 1, "NO_PH", "Neha Patil", 0, [["cs", 55], ["acc", 25], ["ndr", 15]]],
  ["Loom Lane", 1, "NO_PH", "Aman Gupta", 2, [["cs", 60], ["ret", 30]]],
  ["Urban Tiffin", 2, "365", "Zoya Khan", 5, [["cs", 65], ["soc", 30]]],
  ["Glow Garage", 2, "365", "Dev Malhotra", 0, [["cs", 55], ["acc", 35]]],
  ["Paws Pantry", 2, "NO_PH", "Riya Sen", 6, [["cs", 50], ["acc", 25], ["ndr", 20]]],
  ["Copper Cup", 3, "365", "Harsh Vora", 4, [["cs", 60], ["ndr", 30]]],
  ["Velvet Vine", 3, "365", "Ananya Reddy", 0, [["cs", 55], ["acc", 40]]],
  ["Fern & Fable", 3, "NO_PH", "Yash Thakur", 1, [["cs", 50], ["ret", 25], ["ndr", 20]]],
];
// One owner, closed Sundays and holidays. Each person owns two of these.
const SMALL: [string, string, number, string, Work[], Work[]][] = [
  ["Inkwell Studio", "Button Bazaar", 0, "Lata Deshmukh", [["cs", 45]], [["cs", 30], ["acc", 20]]],
  ["Saffron Desk", "Tide & Timber", 1, "Imran Qureshi", [["cs", 40]], [["cs", 35], ["ndr", 20]]],
  ["Marigold Home", "Quartz Kids", 3, "Sneha Bhatt", [["cs", 35], ["ret", 15]], [["cs", 45]]],
];
// Shared brands: work first, then who owns which of it, by position
const SHARED: { brand: string; pod: number; calendar: Calendar; work: Work[]; people: [string, number | null, number[]][] }[] = [
  { brand: "Atlas Luggage", pod: 0, calendar: "365", work: [["cs", 55], ["acc", 40]], people: [["Gaurav Kapoor", 0, [0]], ["Simran Gill", 6, [1]]] },
  // Support runs every day while Retention closes on Sundays and holidays
  { brand: "Honeybee Foods", pod: 1, calendar: "365", work: [["cs", 60], ["ret", 35, { calendar: "NO_SUN_PH" }]], people: [["Varun Shetty", 1, [0]], ["Kavya Nambiar", 0, [1]]] },
  // Two people on the same process; Mondays need both
  { brand: "Drift Audio", pod: 2, calendar: "NO_PH", work: [["cs", 55, { weekdayMin: { "1": 2 } }], ["ndr", 30]], people: [["Omkar Jadhav", 0, [0]], ["Diya Fernandes", 6, [0, 1]]] },
  // Three people on separate processes
  { brand: "Zephyr Active", pod: 2, calendar: "365", work: [["cs", 75], ["acc", 55], ["ndr", 35], ["ret", 30]], people: [["Nitin Yadav", 0, [0]], ["Priya Chawla", 2, [1]], ["Joel D'Souza", 6, [2, 3]]] },
  // Support needs two people on weekdays and one at weekends
  { brand: "Lumen Electronics", pod: 3, calendar: "365", work: [["cs", 70, { minStaff: 2, weekdayMin: { "0": 1, "6": 1 } }], ["acc", 40, { windowStart: "12:00", windowEnd: "18:00" }], ["soc", 35, { windowStart: "12:00", windowEnd: "20:00" }]], people: [["Sameer Ansari", 0, [0]], ["Trisha Ghosh", 6, [0]], ["Manav Sethi", 0, [1, 2]]] },
];

const HOLIDAYS_2027: [string, string][] = [
  ["2027-01-26", "Republic Day"], ["2027-02-19", "Shivaji Jayanti"], ["2027-03-10", "Ramzan Id"], ["2027-03-22", "Holi"], ["2027-04-07", "Gudi Padwa"],
  ["2027-05-01", "Maharashtra Day"], ["2027-08-15", "Independence Day"], ["2027-09-04", "Ganesh Chaturthi"], ["2027-10-02", "Gandhi Jayanti"],
  ["2027-10-29", "Diwali"], ["2027-12-25", "Christmas"],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function sampleConfig(): Config {
  const employees: Employee[] = [], brands: Brand[] = [], brandProcesses: BrandProcess[] = [], assignments: Assignment[] = [];
  const person = (name: string, pod: number, role: Employee["role"], preferredOff: number | null, skills: string[]) => {
    const id = "e-" + slug(name);
    employees.push({ id, name, podId: "pod-" + slug(PODS[pod]), role, preferredOff, unavailableWeekdays: [], skills, shiftId: "sh-general", startDate: null, endDate: null });
    return id;
  };
  const addBrand = (name: string, pod: number, calendar: Calendar, work: Work[]) => {
    const id = "b-" + slug(name);
    brands.push({ id, name, podId: "pod-" + slug(PODS[pod]), calendar });
    return work.map(([p, load, o]) => {
      const bp: BrandProcess = { id: `${id}-${p}`, brandId: id, processId: p, calendar: null, minStaff: 1, weekdayMin: {}, windowStart: "10:00", windowEnd: "18:00", load, startDate: null, endDate: null, ...o };
      brandProcesses.push(bp);
      return bp;
    });
  };
  const own = (employeeId: string, bps: BrandProcess[]) => bps.forEach((b) => assignments.push({ id: `a-${slug(employeeId)}-${b.id}`, employeeId, brandProcessId: b.id, kind: "owner", startDate: null, endDate: null }));

  LEADS.forEach((n, i) => person(n, i, "lead", 0, ["cs", "acc"]));
  for (const [brand, pod, cal, owner, pref, work] of DAILY) own(person(owner, pod, "member", pref, work.map((w) => w[0])), addBrand(brand, pod, cal, work));
  for (const [b1, b2, pod, owner, w1, w2] of SMALL) {
    const id = person(owner, pod, "member", 0, [...new Set([...w1, ...w2].map((w) => w[0]))]);
    own(id, addBrand(b1, pod, "NO_SUN_PH", w1)); own(id, addBrand(b2, pod, "NO_SUN_PH", w2));
  }
  for (const s of SHARED) {
    const bps = addBrand(s.brand, s.pod, s.calendar, s.work);
    // Colleagues on a shared brand are trained in each other's work
    for (const [name, pref, idx] of s.people) own(person(name, s.pod, "member", pref, s.work.map((w) => w[0])), idx.map((i) => bps[i]));
  }
  // A reliever is trained in every process their pod runs
  RELIEVERS.forEach((n, i) => {
    const pod = "pod-" + slug(PODS[i]);
    const skills = [...new Set(brandProcesses.filter((b) => brands.find((x) => x.id === b.brandId)!.podId === pod).map((b) => b.processId))];
    person(n, i, "reliever", null, skills);
  });

  const leave = (id: string, name: string, startDate: string, endDate: string, reason: string, status: "approved" | "pending" = "approved") => ({ id, employeeId: "e-" + slug(name), startDate, endDate, reason, status });
  return inIdOrder({
    pods: PODS.map((n, i) => ({ id: "pod-" + slug(n), name: n, leadId: "e-" + slug(LEADS[i]) })),
    employees, brands, brandProcesses, assignments,
    processes: [
      { id: "cs", name: "Customer Support", short: "CS" }, { id: "acc", name: "Abandoned Cart Conversions", short: "ACC" },
      { id: "ndr", name: "Non-Delivery Reports", short: "NDR" }, { id: "ret", name: "Retention", short: "RET" }, { id: "soc", name: "Social Inbox", short: "SOC" },
    ],
    coverageOverrides: [],
    shifts: [
      { id: "sh-general", name: "General", start: "10:00", end: "19:00" }, { id: "sh-early", name: "Early", start: "08:00", end: "17:00" },
      { id: "sh-late", name: "Late", start: "12:00", end: "21:00" },
    ],
    holidays: [["2026-12-25", "Christmas"] as [string, string], ...HOLIDAYS_2027].map(([date, name]): Holiday => ({ id: "h-" + date, date, name, brandId: null })),
    leaves: [
      leave("l-1", "Aditi Sharma", "2027-01-12", "2027-01-13", "Family function"),
      leave("l-2", "Rahul Menon", "2027-01-20", "2027-01-20", "Medical appointment"),
      leave("l-3", "Priya Chawla", "2027-01-07", "2027-01-08", "Travel"),
      leave("l-4", "Yash Thakur", "2027-01-28", "2027-01-28", "Personal"),
      leave("l-5", "Harsh Vora", "2027-02-10", "2027-02-12", "Wedding", "pending"),
    ],
    compOffs: [{ id: "c-1", employeeId: "e-dev-malhotra", earnedOn: "2026-12-25", expiresOn: "2027-02-23", usedOn: "2027-01-15" }],
    settings: [{ id: "default", targetRun: 6, maxRun: 9, maxLoad: 100, compOffDays: 60, leadsCanCover: true }],
  });
}

/** Published December (gives January its carry-over) and published January. */
export function sampleRosters(cfg: Config): Roster[] {
  const make = (month: string, carry?: Roster): Roster => ({
    id: `r-${month}-1`, month, version: 1, status: "published", note: "Sample roster", accepted: [], rev: 1,
    createdAt: "2026-12-24T09:00:00.000Z", publishedAt: "2026-12-24T09:30:00.000Z",
    cells: generate({ cfg, month, carry: carry?.cells }).cells,
  });
  const dec = make("2026-12");
  return [dec, make("2027-01", dec)];
}
