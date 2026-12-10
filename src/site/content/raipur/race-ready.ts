// Content for the "Race ready" page (/raipur/race-ready) and the home-page teaser.

export type Pacer = {
  name: string;
  race: "42K" | "21K" | "10K";
  time: string; // target finish time, "h:mm"
  reel: string; // Instagram reel URL
  thumb: string; // saved copy of the reel cover in /public (Instagram image links expire)
};

export type Ambassador = { name: string; reel: string; thumb: string };

export const raceReady = {
  // BIB confirmation message (see docs/after-registration-text-flow.md, step 3)
  bibMessageDay: "17 December 2026",
  // Results & race photos card (from Rules: official photographer, photos 1 week after race day)
  photos: "Race photos by Wedding Gatha, the official photographer, will be available to buy and download 1 week after race day.",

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
