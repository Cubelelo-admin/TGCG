import { declarations } from "../declarations";
import type { EventRules } from "../types";

// Rules, regulations and FAQ for TGCG Raigarh 2027.
// Copied from TGCG Raipur (src/content/raipur/rules.ts) and adapted to Raigarh: 21/10/6 KM, ₹500,
// prizes for competitive 21 & 10 KM and the 6 KM top 3 in each category (amounts in index.ts), BIB collection at Srijan Sabhakaksh, 6:00 / 6:45 / 7:30 AM starts.
// Not included (Raipur-only until confirmed for Raigarh): late registration window.
export const raigarhRules: EventRules = {
  sections: [
    {
      id: "prize-money",
      title: "Cash prize money",
      titleHi: "नकद पुरस्कार",
      items: [
        "Valid for the competitive 21 KM and 10 KM, and for the 6 KM. The 6 KM needs no competitive entry.",
        "Prizes are for the top 3 in each of these: Open (any gender), Women, 45 years and above men, and 45 years and above women.",
        "All competitive runners (21 KM and 10 KM), and 6 KM runners who want to be ranked for a prize, must cross the start line within 5 minutes of the gun for their race. A runner who starts later loses any prize and rank.",
        "Prize ranks are decided by gun time (from the start gun to your finish). All other finish times are chip time.",
        "Prizes are declared only if a minimum of 10 runners finish the race in the respective category.",
      ],
      link: { href: "/rules#prize-distribution", label: "All prize rules →" },
    },
    {
      id: "general",
      title: "Rules & regulations",
      titleHi: "नियम",
      items: [
        "All runners must follow the race rules and the Run Commander's directions.",
        "Half marathon entrants must be 16 years or older, 10 KM entrants 14 or older and 6 KM entrants 12 or older, on race day.",
        "Entries are personal to the applicant. Entry fees are non-refundable and non-deferrable. Any runner who competes with another person's BIB will be disqualified. Numbers are issued only to the athlete who completed the application form, except with the specific authority of the Race Organiser.",
        "No refund can be given if the race has to be cancelled or postponed due to circumstances outside the organisers' control.",
        "The organisers reserve the right to refuse or cancel applications, including duplicate applications, or to alter the date of the event, the course route or the distance.",
        "The organisers, sponsors, charities, suppliers and/or their agents are not liable for any injury, loss or expense arising from your participation in this event.",
        "All runners must complete the personal, contact and health details on the back of their race number.",
        "All competitive runners (21 KM and 10 KM), and 6 KM runners who want to be ranked for a prize, must cross the start line within 5 minutes of the gun for their race. A runner who starts later loses any prize and rank.",
        "Competitive runners must line up in the competitive zone at the front of the start area.",
        "No wheeled vehicles (prams, buggies etc.), dogs or following cycles are allowed anywhere on the track. If anyone is found assisting a runner, the runner will be disqualified.",
        "We strongly recommend that you do not race wearing headphones. You need to be fully aware of your surroundings.",
        "Race Commanders and medical team members can disqualify and remove any runner they consider to be acting dangerously or unfit to compete.",
        "Disqualified runners will be removed from the results and may be banned from future events.",
        "You don't need to wear an official club or team kit. Wear any sports jersey of your choice and comfort.",
        "Please help fellow runners who get injured during the run, and report any casualty immediately to the nearest first-aid post or Race Commander.",
        "In the event of any dispute, the decision of the Race Referee and Race Director is final.",
        "We use a BIB tag with the timing device already attached to your number. Wear your number clearly visible on the front of your running vest / T-shirt. Don't alter it in any way or cover it with clothing or a tri belt. Don't bend, twist or fold it.",
        "Use a coupon code only once. In case of duplicate use, the later entry will be disqualified.",
        "You may not receive assistance from your coach or friends on the route, at the start line or in the holding area. If you need help, contact a volunteer.",
        "Run guides are only meant to assist; runners must use their own discretion on the track.",
        "Competitive runners may not be paced by anyone who is not running in their race (cyclists, runners from other races, or anyone without a BIB). A runner paced this way will be disqualified.",
        "Anyone accompanying you (attendant, friend, coach) must have a valid BIB / ticket. Otherwise the Race Director may ask them to leave the premises or disqualify the runner.",
        "All minors entering must have consent from a parent / guardian.",
        "Children running with guardians are the guardians' responsibility.",
        "We follow chip time; prize ranks use gun time. Runners must pass over every timing mat on the road. A runner who misses a timing mat or cuts the course will be disqualified.",
        "Know the course before race day: study the course map. There are no route escorts with you. Don't rely on pacers, the lead cyclist or other runners for directions; following the right route is your own responsibility.",
        "Anyone without a BIB / valid ticket / event ID will be asked to leave the areas marked for the run and refreshments.",
        "Hydration, snacks and support material are only for event participants.",
        "All props and material used for the event are the property of their owners. Anyone tampering with them is liable for legal action.",
        "Every participant makes their own arrangements for travel, stay and food; the organisers may not supply them.",
        "All communication will be by email, WhatsApp and SMS.",
        "Audio, video or photos you record at BIB collection or on race day are for personal use only, not for any commercial purpose. The official photographer of TGCG Raigarh 2027 is Wedding Gatha; individual runner photos will be free to download from the official photo gallery for 1 month after they are uploaded.",
        "Fees are not refunded for non-participation, including not collecting your BIB, or not being allowed to run on race day due to high temperature or being unwell.",
        "The Event Promoter may amend or alter these terms at any time without notice.",
        "The Promoter may disqualify or exclude anyone who gives incorrect details on the entry form or is suspected of having taken banned substances. No refund will be made.",
        "No result or certificate is given to runners who do not start at the start time of the race they are confirmed in.",
        "If you tamper with the BIB tag or remove / exchange it with another runner, you won't get an official finish time or timing certificate. No chip, no timing, no prize money.",
        "Only confirmed participants wearing a current TGCG Raigarh 2027 BIB are allowed on the route. Anyone with the wrong BIB or no BIB will be disqualified and removed by security.",
        "Please cooperate with the police and security personnel at the venue and on the route. Participants and supporters may be checked at random on race day, for your own security.",
        "Photos taken of runners at any TGCG event, before and on race day, may be used to promote the event.",
      ],
    },
    {
      id: "prize-distribution",
      title: "Prize announcement & money distribution",
      titleHi: "पुरस्कार वितरण",
      items: [
        "Prize winners are eligible to receive only one prize.",
        "Each participant can win in only 1 category; qualification in other categories is then void. The prize is given for the higher category.",
        "A woman who finishes in the Open top 3 takes the Open prize, and the Women's prizes go to the next women finishers.",
        "In case of a result dispute, or 2 or more winners with the same timing, the prize will be shared between them.",
        "Prizes are given to the top 3 in each category: in the 21 KM and 10 KM, among runners registered as competitive; in the 6 KM, with no competitive entry needed. The non-competitive 21 KM and 10 KM may have prizes for motivation only (subject to availability).",
        "Competitive runners must submit all documents online / offline before and after the run as needed; failing to do so may lead to disqualification.",
        "6 KM winners must submit their photo ID, proof of age and bank details after the race. The prize is paid only after these are verified.",
        "Any runner debarred or disqualified for using banned substances (drugs / doping) loses their result and any prize. The prize goes to the next finisher in that category, and the runners below move up one place. A prize already paid must be returned.",
        "Competitive runners may be picked for a drug test on race day. Refusing the test, or not turning up for it, counts as a positive test.",
        "Runners currently banned by NADA, World Athletics or the Athletics Federation of India cannot run in the competitive category.",
        "All results announced on race day are provisional and may change after verification. The final result will be declared within 15 days of race day, on or before 22 February 2027.",
        "All prize winners (competitive or non-competitive) must produce valid documents and bank details for verification. Prizes are given within one month of the result declaration, after deduction of applicable taxes.",
        "Prizes / ranks are declared only if a minimum of 10 runners finish the race in the respective category. The final decision rests with the Race Director.",
        "Winners' names are announced at the end of the races. This list is tentative, subject to final analysis and confirmation by the Race Officials and Timing authority.",
        "Cheques / online transfers are made within 30 working days of the announcement, once the officials have ratified the winners' list and there are no conflicting claims.",
        "Prize money is subject to Indian Income Tax rules; any tax deducted is borne by the winner.",
        "Winners may be asked for further proof of identity / age before prize money is paid.",
        "Winners must not remove their BIBs before the prize distribution, and BIBs must be clearly visible (not covered by jackets etc.).",
        "Prize money is paid by cheque or online transfer only.",
        "Any question or controversy not covered by these rules will be decided by the Organisers (TGCG team), whose decision is final.",
        "The Organiser's decision on rankings and prize money entitlement is final and binding on all.",
      ],
    },
    {
      id: "bib-collection",
      title: "BIB collection",
      titleHi: "बिब कलेक्शन",
      items: [
        "All confirmed participants must collect their running number BIB at Srijan Sabhakaksh (Srijan Kaksh), District Collectorate campus, Raigarh, on 5 February 2027 (3 PM to 7 PM) or 6 February 2027 (11 AM to 5 PM). BIBs are not posted to any address and are not given out on race day.",
        "Collect your BIB in person. If you can't, an authorised representative may collect it for you, carrying (a) a soft copy of your confirmation email / SMS with your BIB number and (b) a soft copy of your photo ID (Aadhaar, PAN or passport).",
        "A maximum of two race kits are issued to one person: a registered participant can collect for themselves and one more person ONLY.",
        "Race kits are issued only on showing the confirmation email / SMS with BIB details.",
        "No bulk / group race kit collection without prior notice.",
      ],
    },
    {
      id: "protests",
      title: "Protests & appeals",
      titleHi: "आपत्ति",
      items: [
        "An athlete and/or their representative can appeal to the Race Director about the official results, in writing, within 30 minutes of the interim announcement of that race's results on race day.",
        "Submit the protest letter at the Help Desk with a non-refundable protest fee of ₹1,000.",
        "The reply to the appeal will be sent by email after 15 days.",
      ],
    },
    {
      id: "medical",
      title: "Medical advice",
      titleHi: "चिकित्सा सलाह",
      items: [
        "If you have any medical condition, mark the front of your number with a prominent waterproof cross, and write brief details of the condition and your medication on the back of your number.",
      ],
    },
    {
      id: "declarations",
      title: "Declarations you agree to when registering",
      titleHi: "पंजीकरण पर घोषणाएँ",
      intro: "Every runner ticks these declarations on the registration form.",
      items: declarations.map((d) => `${d.title}: ${d.text}`),
    },
    {
      id: "refunds-transfers",
      title: "Refunds & transfers",
      titleHi: "रिफंड और ट्रांसफर",
      items: [
        "We incur administrative, medical and other expenses as soon as you register, so tickets cannot be refunded once sold.",
        "Entries cannot be transferred to another person. Never give your race number to anyone else: they will be disqualified, and if part of a team, the team will be disqualified too.",
        "You will not receive any notification until BIB distribution before the event. Your WhatsApp message is the confirmation.",
      ],
    },
  ],
  faq: [
    {
      title: "About the run",
      titleHi: "दौड़ के बारे में",
      items: [
        {
          q: "What are the race categories?",
          a: ["21 KM Half Marathon", "10 KM Beginners Delight", "6 KM Dream Run"],
          link: { href: "/race-info#timings", label: "Schedule & fees" },
        },
        {
          q: "Is there an age limit for each race?",
          a: ["21 KM Half Marathon: 16 years and above.", "10 KM Beginners Delight: 14 years and above.", "6 KM Dream Run: 12 years and above."],
        },
        {
          q: "Is there parking at the start area?",
          a: "Yes. You can park inside Mini Stadium, at the Collectorate, and around the stadium. Follow the marked directions on the day.",
          link: { href: "/race-day", label: "Race-day guide" },
        },
        {
          q: "Are there toilets at the venue and along the course?",
          a: "Yes. There are toilets at Mini Stadium and the Collectorate, and more bio-toilets will be provided.",
          link: { href: "/course-map", label: "Course map" },
        },
        {
          q: "Will there be medical assistance?",
          a: "Yes, there will be first aid on race day. If you feel unwell, we advise you not to run. Follow your doctor's advice.",
        },
        {
          q: "What are the aid stations serving?",
          a: "Aid stations will have water and glucose, and the volunteers will help with anything else you may need.",
        },
        { q: "Can I run for a cause?", a: "You are free to spread your message as long as it is socially acceptable." },
        {
          q: "Is it okay to walk during the event, or do I have to run the entire route?",
          a: "Pace yourself to your capability. You may run, walk or stroll depending on your comfort; just finish within the cut-off.",
        },
      ],
    },
    {
      title: "Registration & fees",
      titleHi: "पंजीकरण और शुल्क",
      items: [
        {
          q: "What is the registration fee?",
          a: [
            "₹500 for every race, competitive or non-competitive. सभी दौड़ों के लिए ₹500।",
            "Competitive (cash prizes): 21 KM and 10 KM.",
            "Non-competitive: 21 KM, 10 KM and 6 KM. In the 6 KM, the top 3 in each category win cash prizes.",
          ],
          link: { href: "/race-info#fees", label: "Fees" },
        },
        {
          q: "What are the modes of payment?",
          a: [
            "Online: our registration website has a secure gateway with all standard payment methods.",
            "Offline: corporates and big groups can register via Excel and pay by cash or any other method.",
          ],
        },
        { q: "What is the last date for registration?", a: "31 January 2027. अंतिम पंजीकरण तिथि: 31 जनवरी 2027।" },
        { q: "Can I change my race category once my application is accepted?", a: "No, that won't be possible." },
        { q: "Can I cancel my registration and get a refund?", a: "No, we don't issue refunds for cancellation." },
        {
          q: "I have not received my registration confirmation email.",
          a: "The mailing system is automated, so your confirmation should reach you. If it doesn't, contact us as soon as possible at letsrunteam@gmail.com.",
        },
        { q: "I missed the last date. Can I register if there is a vacant slot?", a: "No, you can't. Better luck next time!" },
        { q: "Can I transfer my registration to a friend?", a: "No, that won't be possible." },
        {
          q: "On what grounds can my entry be declined?",
          a: "There are no fixed grounds; some are listed in the rules and regulations. The Race Director's decision is final.",
        },
      ],
    },
    {
      title: "Race kit collection",
      titleHi: "रेस किट",
      items: [
        {
          q: "Can someone collect my race kit on my behalf?",
          a: "Yes. Anyone with your confirmation email or SMS can collect your BIB and kit. They should also carry a soft copy of your photo ID.",
          link: { href: "/rules#bib-collection", label: "BIB collection rules" },
        },
        {
          q: "Where and when is race kit and BIB collection?",
          a: [
            "Venue: Srijan Sabhakaksh (Srijan Kaksh), District Collectorate campus, Raigarh.",
            "5 February 2027, 3 PM to 7 PM, and 6 February 2027, 11 AM to 5 PM.",
            "This is your only opportunity to collect your BIB; no requests will be entertained later.",
          ],
          link: { href: "/race-info#bib", label: "BIB collection details" },
        },
      ],
    },
    {
      title: "Race day",
      titleHi: "रेस डे",
      items: [
        {
          q: "Is there prize money for winners?",
          a: "Yes, in the competitive 21 KM and 10 KM, and in the 6 KM (no competitive entry needed). The top 3 win in Open (any gender), in Women, and in 45+ (men and women each). Non-competitive 21 KM and 10 KM runners may get some gifts.",
          link: { href: "/race-info#prizes", label: "Prize money" },
        },
        {
          q: "When will I get my finisher certificate?",
          a: "An e-certificate will be provided to all finishers, which you can download and print.",
          link: { href: "/results", label: "Results & certificates" },
        },
        {
          q: "What are the start times?",
          a: [
            "21 KM Half Marathon: 6:00 AM",
            "10 KM Beginners Delight: 6:45 AM",
            "6 KM Dream Run: 7:30 AM",
            "All runs start on the dot, even with one person at the start line.",
          ],
          link: { href: "/race-day", label: "Full race-day timeline" },
        },
        {
          q: "What is the cut-off time?",
          a: "Half Marathon 3:30 hrs, 10 KM 2:00 hrs, 6 KM 1:30 hrs.",
          link: { href: "/race-info#timings", label: "Timings table" },
        },
        {
          q: "What if I cannot finish my run?",
          a: "If at any time you cannot go further, contact our medical staff or the volunteers on the ground immediately and they will help you.",
        },
      ],
    },
  ],
};
