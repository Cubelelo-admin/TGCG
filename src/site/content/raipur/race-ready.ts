// Content for the "Race ready" page (/raipur/race-ready) and the home-page teaser.

export type Pacer = {
  name: string;
  race: "42K" | "21K" | "10K";
  time: string; // target finish time, "h:mm"
  reel: string; // Instagram reel URL
  thumb: string; // saved copy of the reel cover in /public (Instagram image links expire)
};

export type Ambassador = { name: string; reel: string; thumb: string };

// TGCG Social Street (the post-run area, called "Post-run carnival" until 19 Dec 2026): stalls at the venue, grouped as on the organiser's list (13 Dec 2026).
// Numbers are the stall numbers within each area, as on the layout.
export type Stall = { n: number; name: string; text: string };
export type StallGroup = { area: string; areaHi: string; icon: string; title: string; stalls: Stall[] };

export const raceReady = {
  // When each step happens (the timeline at the top of the page)
  stepWhen: { bib: "18–19 Dec", prep: "Night before", race: "Sun 20 Dec", carnival: "After you finish" },

  carnival: {
    // Venue layout image: save it in public/events/raipur/ and set the path here, e.g. "/events/raipur/carnival-layout.jpg"
    layoutImage: undefined as string | undefined,
    groups: [
      {
        area: "Outside",
        areaHi: "बाहर",
        icon: "💧",
        title: "Runner services & morning tea",
        stalls: [
          { n: 1, name: "Nectar", text: "Sip your morning tea, black coffee and butter toast." },
          { n: 2, name: "Hair Braiding", text: "Trendy braids and fun hairstyling." },
          { n: 3, name: "Baggage Counter", text: "Safe and convenient luggage storage." },
          { n: 4, name: "Hydration Stall", text: "Refreshing water and hydration support for runners." },
          { n: 5, name: "Medical Stall", text: "First aid and basic medical assistance." },
          { n: 6, name: "F95", text: "Physiotherapy." },
        ],
      },
      {
        area: "Inside · Stalls 2",
        areaHi: "अंदर · स्टॉल 2",
        icon: "💆",
        title: "Recovery & games",
        stalls: [
          { n: 1, name: "Five Lotus", text: "Wellness & nature cure centre: holistic wellness and natural healing therapies." },
          { n: 2, name: "F95", text: "Physiotherapy and recovery support for runners." },
          { n: 3, name: "Game Zone", text: "Fun games and exciting activities for all ages." },
          { n: 4, name: "Game Zone 2", text: "More games and activities." },
        ],
      },
      {
        area: "Inside · Stalls 1",
        areaHi: "अंदर · स्टॉल 1",
        icon: "☕",
        title: "Food & beverage",
        stalls: [
          { n: 1, name: "Lore Café", text: "A cosy café serving cookies, cakes, overnight oats, cold brews, lattes and more." },
          { n: 2, name: "Caring Curations", text: "Wholesome and delicious millet-based snacks." },
          { n: 3, name: "Tattvaras", text: "Fresh, healthy and refreshing juices." },
          { n: 4, name: "Navkar", text: "Amla-based delights, including amla mukhwas and amla treats." },
          { n: 5, name: "Super Amal", text: "A tempting range of delicious dry snacks." },
          { n: 6, name: "Caya Café", text: "Gourmet café treats: avocado toast, artisan croissants, cream cheese toasts, cookies and pastries." },
          { n: 7, name: "Akshay Greens", text: "Fresh and nutritious salads and microgreens." },
          { n: 8, name: "Hny Rush 2", text: "Energy gels to fuel your run and boost endurance." },
        ],
      },
      {
        area: "Inside · Stalls 1",
        areaHi: "अंदर · स्टॉल 1",
        icon: "👟",
        title: "Health, fitness & lifestyle",
        stalls: [
          { n: 9, name: "Nourish Me", text: "Body composition analysis with instant health reports, plus a range of healthy flours." },
          { n: 10, name: "Techno Sport", text: "Stylish and performance-driven sportswear." },
          { n: 11, name: "Trnd RPBLK", text: "Trendy and comfortable sports shoes." },
          { n: 12, name: "Let's Run Merchandise & Raigarh TGCG Registration", text: "Official Let's Run merchandise, and register for the Raigarh TGCG run." },
        ],
      },
      {
        area: "Inside · Stalls 1",
        areaHi: "अंदर · स्टॉल 1",
        icon: "🏺",
        title: "Art, crafts & shopping",
        stalls: [
          { n: 13, name: "3D Goblet", text: "Turn creative ideas into unique 3D-printed objects." },
          { n: 14, name: "Nishani", text: "Turn your favourite photographs into instant personalised magnets." },
          { n: 15, name: "Maati Kala", text: "Beautiful handmade clay utensils and traditional pottery." },
        ],
      },
      {
        area: "Inside · Stalls 1",
        areaHi: "अंदर · स्टॉल 1",
        icon: "🧒",
        title: "Kids' activities",
        stalls: [
          { n: 16, name: "Rachastha", text: "Free-flow clay modelling for kids." },
          { n: 17, name: "Origami", text: "Paper-folding fun: make exciting shapes and objects." },
          { n: 18, name: "Shuttle Flick", text: "A fun, badminton-inspired shuttle game." },
        ],
      },
      {
        area: "Inside · Stalls 1",
        areaHi: "अंदर · स्टॉल 1",
        icon: "🔮",
        title: "Experiences & attractions",
        stalls: [
          { n: 19, name: "Maalish", text: "Relax, rejuvenate and refresh with a soothing massage." },
          { n: 20, name: "Rural Magic", text: "The charm, creativity and magic of rural traditions." },
          { n: 21, name: "Tarot", text: "See what the cards reveal about your journey ahead." },
          { n: 22, name: "Pandit", text: "Astrological insights and guidance from a traditional pandit." },
        ],
      },
    ] satisfies StallGroup[],
  },

  // BIB confirmation message (see docs/after-registration-text-flow.md, step 3)
  bibMessageDay: "17 December 2026",

  // Pacers announced on @tgcg.run. To add one: save the reel cover as public/events/raipur/pacers/<reel id>.jpg
  // and add a line here. Cards are sorted by race, then by finish time.
  pacers: [
    { name: "Ranjan Nayak", race: "42K", time: "4:30", reel: "https://www.instagram.com/reel/DguqwLEB2q-/", thumb: "/events/raipur/pacers/DguqwLEB2q-.jpg" },
    { name: "Nimish Thakkar", race: "21K", time: "1:59", reel: "https://www.instagram.com/reel/Dgr8FJPsPnK/", thumb: "/events/raipur/pacers/Dgr8FJPsPnK.jpg" },
    { name: "Ranjit Mishra", race: "21K", time: "2:15", reel: "https://www.instagram.com/reel/DguqrXlT5gj/", thumb: "/events/raipur/pacers/DguqrXlT5gj.jpg" },
    { name: "Ajay Deep Jhang", race: "21K", time: "2:30", reel: "https://www.instagram.com/reel/Dgr7t71Ar1A/", thumb: "/events/raipur/pacers/Dgr7t71Ar1A.jpg" },
    { name: "Saraswati", race: "10K", time: "1:00", reel: "https://www.instagram.com/reel/DgxGTaYgbpi/", thumb: "/events/raipur/pacers/DgxGTaYgbpi.jpg" },
    { name: "Basanti Singh", race: "10K", time: "1:10", reel: "https://www.instagram.com/reel/DgxHYDWA-SJ/", thumb: "/events/raipur/pacers/DgxHYDWA-SJ.jpg" },
  ] satisfies Pacer[],

  // TGCG ambassadors announced on @tgcg.run (cover saved as public/events/raipur/ambassadors/<reel id>.jpg).
  ambassadors: [
    { name: "Neha Motwani", reel: "https://www.instagram.com/reel/Dgw8uKegAFH/", thumb: "/events/raipur/ambassadors/Dgw8uKegAFH.jpg" },
    { name: "Abhishek Khandelwal", reel: "https://www.instagram.com/reel/DgxJGAOAW1p/", thumb: "/events/raipur/ambassadors/DgxJGAOAW1p.jpg" },
    { name: "Archana Vyas", reel: "https://www.instagram.com/reel/Dgw_2guAnru/", thumb: "/events/raipur/ambassadors/Dgw_2guAnru.jpg" },
    { name: "Dharani Sai", reel: "https://www.instagram.com/reel/Dgw_8dgAzfQ/", thumb: "/events/raipur/ambassadors/Dgw_8dgAzfQ.jpg" },
    { name: "Raunak Ruprela", reel: "https://www.instagram.com/reel/DgxALu_g_Al/", thumb: "/events/raipur/ambassadors/DgxALu_g_Al.jpg" },
  ] satisfies Ambassador[],
};
