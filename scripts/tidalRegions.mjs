// NOAA's VDatum regional tidal surfaces: the pins for `npm run setup -- --tidal`
// (CS-1745; CS-255's answer: fetch from NOAA in setup, re-host nothing).
//
// Each region is one zip from NOAA's VDatum download page
// (https://vdatum.noaa.gov/download.php; the page's own URL is
// download.html), read 2026-12-05. A zip holds binary GTX grids
// (https://vdatum.noaa.gov/docs/gtx_info.html): the topography of the sea
// surface (`tss`, NAVD88 relative to local mean sea level) and the tidal datums
// relative to local mean sea level (`mllw`, `mlw`, `mhw`, `mhhw`). Each zip is
// pinned by its length and SHA-256; NOAA replaces a region's zip under a new
// version number, and a changed file fails the pin, so setup says so rather
// than keeping what it wasn't given.
//
// `mcuCm` is NOAA's maximum cumulative uncertainty for the region, one
// standard deviation in centimeters, from Table 1 of "Estimation of Vertical
// Uncertainties in VDatum" (https://vdatum.noaa.gov/docs/est_uncertainties.html,
// read 2026-12-05). It covers random errors in the whole chain from the
// ellipsoid to the tidal datum, source data included, and leaves out
// systematic errors such as subsidence (NOAA's own words).
//
// Left out, and why:
//  - Puerto Rico and the U.S. Virgin Islands (PRVI01, PRVIis00, PRVIof00):
//    their base datum is PRVD02 or VIVD09, not NAVD88, which the chain here
//    goes through.
//  - MDVAchb12 and the Columbia River's CRD: another layout in the zip
//    (the grids are not named `<region>_<surface>.gtx`), and MDVAchb12's
//    uncertainty row is commented out on NOAA's page.
//  - FLsouth01: the older version of FLsouth12's area.

/** Where NOAA serves the zips, and the pages the pins come from. */
export const TIDAL_ORIGIN = "https://vdatum.noaa.gov/download/data/";
export const TIDAL_PAGE = "https://vdatum.noaa.gov/download.php";
export const TIDAL_TERMS = "https://vdatum.noaa.gov/download_agreement.html";
export const TIDAL_UNCERTAINTY_PAGE =
  "https://vdatum.noaa.gov/docs/est_uncertainties.html";

/**
 * @typedef {{
 *   name: string;
 *   title: string;
 *   mcuCm: number;
 *   bytes: number;
 *   sha256: string;
 *   note?: string;
 * }} TidalRegion
 */

/** @type {readonly TidalRegion[]} */
export const TIDAL_REGIONS = [
  {
    name: "MENHMAgome23_8301",
    title: "Maine/New Hampshire/Massachusetts - Gulf of Maine, Version 2.3",
    mcuCm: 13.4,
    bytes: 59203838,
    sha256:
      "a09bef5723cd84ea3d698566ff261b810d34c95db3ac3215ac4e0f11853c2be4",
    note: "NOAA's VDatum page names an identified error in this region's grids near Bath, Maine: the uncertainty there is higher than 50 cm.",
  },
  {
    name: "RICTbis44_8301",
    title: "New York/Connecticut/Rhode Island - Outer NY Bight, eastern Long Island Sound, Block Island Sound, Version 4.4",
    mcuCm: 9.4,
    bytes: 12825903,
    sha256:
      "7b7545f706742f0f6ec3117686d0eea596531fcc4a9027ef89bd84de94f9481d",
  },
  {
    name: "NYgr8bay34_8301",
    title: "New York - The Great South Bay, Version 3.4",
    mcuCm: 9.4,
    bytes: 3174550,
    sha256:
      "39a15ca3064fefb1ad661d3e09bd7ccf5eeecd87155fe51550ac2a2b05588856",
  },
  {
    name: "NYNJhbr34_8301",
    title: "New Jersey/New York/Connecticut - Northern NJ, NY Harbor, western Long Island Sound, Version 3.4",
    mcuCm: 9.1,
    bytes: 5212858,
    sha256:
      "fb1536161c9aa8870597d971ff34eb2967c790388555d85c0f8a1371ddb2c7c5",
  },
  {
    name: "NJncstemb12_8301",
    title: "New Jersey - coastal embayment - North, Version 1.2",
    mcuCm: 9.0,
    bytes: 2543868,
    sha256:
      "b9309db3ce738d07d4388e4b138c8f66ca80fa19a4e7409cf5faa74144c24cf2",
  },
  {
    name: "NJscstemb32_8301",
    title: "New Jersey - coastal embayment - South, Version 3.2",
    mcuCm: 6.5,
    bytes: 1676942,
    sha256:
      "a1617d185953bf0ee6c2a3326a223fae6aee3d3911529432ee4378aa0a36fe74",
  },
  {
    name: "NJVAmab33_8301",
    title: "Virginia/Maryland/Delaware/New Jersey - Mid-Atlantic Bight shelf, Version 3.3",
    mcuCm: 6.8,
    bytes: 8297223,
    sha256:
      "bb31a6eb5c65e7ae74775117172ed23ffe694072987bfba451aa24312acbecf4",
  },
  {
    name: "DEdelbay33_8301",
    title: "Delaware - Delaware Bay, Version 3.3",
    mcuCm: 6.4,
    bytes: 921351,
    sha256:
      "d275bffe06a0903e51935a41076e87ce9ba974e315b440dcf55466e75a48e9d6",
  },
  {
    name: "MDVAechb11_8301",
    title: "Virginia/Maryland - East Chesapeake Bay, Version 1.1",
    mcuCm: 6.5,
    bytes: 6257209,
    sha256:
      "43b26926beeb46063dc06253bf5b6edfa46cfcfead73e8fbba0291fcc8c9bb69",
  },
  {
    name: "MDnwchb11_8301",
    title: "Maryland - Northwest Chesapeake Bay, Version 1.1",
    mcuCm: 6.5,
    bytes: 3944422,
    sha256:
      "6b2c6ff5c85a7973ad496176d8fc689fcbd7e7ee629fb485cb21b8577cb69a0a",
  },
  {
    name: "VAswchb11_8301",
    title: "Virginia - Southwest Chesapeake Bay, Version 1.1",
    mcuCm: 6.5,
    bytes: 2502160,
    sha256:
      "2b2bb751641b09c5031fd16e8e7288ab28c4b269727e30207ed732ce307bb306",
  },
  {
    name: "DEVAemb23_8301",
    title: "Virginia/Maryland/Delaware - Coastal embayment, Version 2.3",
    mcuCm: 6.6,
    bytes: 1489564,
    sha256:
      "ad32d1b979be8b1b316060e89510066c9161cacef8b529d04a8e4d7096b58e68",
  },
  {
    name: "NCinner11_8301",
    title: "North Carolina - Inland waterways and sounds, Version 1.1",
    mcuCm: 9.9,
    bytes: 9303976,
    sha256:
      "51b0f43f9121c78983cdd500b6fee783616f8d996d02f74ac1dd6b17087fe449",
  },
  {
    name: "NCcoast11_8301",
    title: "North Carolina - Coastal shelf, Version 1.1",
    mcuCm: 9.9,
    bytes: 104761407,
    sha256:
      "a2db9addbc67c15343ee8f33544e8490b1884dc2b6566bf7d92458a82a0c9484",
  },
  {
    name: "GASCNCsab31_8301",
    title: "Georgia/South Carolina/North Carolina - Sapelo Island GA to New River NC, Version 3.1",
    mcuCm: 15.5,
    bytes: 39166095,
    sha256:
      "cdf55d5a34a127c3fe6f278104bd3c32c11f4d53d119c17801128ab2ef71197a",
  },
  {
    name: "FLGAeastshelf41_8301",
    title: "Florida/Georgia - Shelf, Fort Lauderdale FL to Sapelo Island GA, Version 4.1",
    mcuCm: 10.4,
    bytes: 34972159,
    sha256:
      "8a2fade566450ab337bf72f0bccc55e9623a433b8d215358d10007a2c2c2363c",
  },
  {
    name: "FLGAeastbays31_8301",
    title: "Florida/Georgia - Coastal waterways, Fort Lauderdale FL to Sapelo Island GA, Version 3.1",
    mcuCm: 11.1,
    bytes: 3798308,
    sha256:
      "f5b2264cddaa7ee4baab60af6fb099b82d45c63d53faefd489d6cad0ccc2931f",
  },
  {
    name: "FLsouth12_8301",
    title: "Florida - South Florida, Naples to Fort Lauderdale FL, and Florida Bay, Version 02",
    mcuCm: 9.6,
    bytes: 19300174,
    sha256:
      "5930427e3c07080afcbdb5c3d7a4f4fb13d2b67e4025c0099f3e7ccc825fab4a",
  },
  {
    name: "FLsoicw01_8301",
    title: "Florida - South Florida Inland Waterways, Version 01",
    mcuCm: 9.4,
    bytes: 75885,
    sha256:
      "172ee6065fe2792bec1c16e447265e2e66b00ac63cb791e0e1c577ef5a2154fe",
  },
  {
    name: "FLwest01_8301",
    title: "Florida - Anclote Key to Naples, Version 01(TSS Revised: 22Aug2013)",
    mcuCm: 13.0,
    bytes: 16170304,
    sha256:
      "359a736e6b310303acf067edcbe7ba911ed80599dda4ca864ea7ad2e73c7fb86",
  },
  {
    name: "FLapalach01_8301",
    title: "Florida - Apalachicola to Anclote Key, Version 01",
    mcuCm: 10.2,
    bytes: 12974505,
    sha256:
      "59cbd63a4f02d6dd5b8ef7f46985f72b1b3cecc0bb19ee541810dec1b43c5170",
  },
  {
    name: "FLjoseph03_8301",
    title: "Florida - St. Joseph Bay and the Gulf Coast, Version 03",
    mcuCm: 8.6,
    bytes: 90556,
    sha256:
      "f8a09727fe2f67603f8c6018a2003b46a5fcd6859a9e9eba1a7fe5b8be337de9",
  },
  {
    name: "FLandrew02_8301",
    title: "Florida - St. Andrew Bay and the Gulf Coast, Version 02",
    mcuCm: 8.0,
    bytes: 238602,
    sha256:
      "3bc7fc1456c7b97effd50ddee5c6d0cecd56e944beff527cc5fe4d1b810b7808",
  },
  {
    name: "FLpensac02_8301",
    title: "Florida - Perdido, Pensacola and Choctawhatchee Bays, Version 02",
    mcuCm: 8.3,
    bytes: 731620,
    sha256:
      "cfc48af05b9feaee4ce6f6e82c93dbbd658c7e4ced012108383bb601ccc63030",
  },
  {
    name: "ALFLgom02_8301",
    title: "Florida/Alabama - Gulf Coast from Mobile Bay to east of Choctawhatchee Bay, Version 02",
    mcuCm: 8.1,
    bytes: 4963996,
    sha256:
      "3277c7fbfbe33a4aa0f1b0b6a753841d3854933cc8c0a920c880c135867b96fa",
  },
  {
    name: "ALmobile02_8301",
    title: "Alabama - Mobile Bay and Perdido Bay, Version 02",
    mcuCm: 8.2,
    bytes: 401558,
    sha256:
      "b4cdf04c582986fa79dcbfdd88a0ee4f19b283ec8a56fb78d9ef4021e42f8f40",
  },
  {
    name: "LAmobile02_8301",
    title: "Louisiana/Mississippi - Eastern Louisiana to Mississippi Sound, Version 02",
    mcuCm: 17.1,
    bytes: 31527510,
    sha256:
      "21cf9f69e9c2a6bede35c862dd45de848779313074e089ab40c413d418b3b942",
    note: "NOAA's VDatum page says uncertainty in parts of this region, from the Mississippi River Delta north to Lake Pontchartrain, is 20 to 50 cm.",
  },
  {
    name: "LAatchaf00_8301",
    title: "Louisiana - Atchafalaya, Version 00",
    mcuCm: 6.0,
    bytes: 9169975,
    sha256:
      "d7c20c3d8b4f6f718df62a84cfbf579c9a373092f1138d9c9dbc02ef79da8671",
  },
  {
    name: "LATXintra00_8301",
    title: "Louisiana/Texas - Intracoastal, Version 00",
    mcuCm: 5.5,
    bytes: 5603497,
    sha256:
      "5ec53364ed97c9c0d9fc2ba2ed08f1e2af9242fd816aaec6edd05e04240a30bd",
  },
  {
    name: "LATXoffshr00_8301",
    title: "Louisiana/Texas - Gulf Coast nearshore, Version 00",
    mcuCm: 6.2,
    bytes: 2294388,
    sha256:
      "df2975ab299694bce04fc23c0f9db67e3a436b58e83120958df2961a4f5c45ed",
  },
  {
    name: "TXcentr00_8301",
    title: "Texas - Central Intracoastal, Version 00",
    mcuCm: 5.9,
    bytes: 13703910,
    sha256:
      "3c2a7852021757a7a3bfa84b58d12445ff8b74fbaeb5a9edbf53ab784b27503e",
  },
  {
    name: "TXintra00_8301",
    title: "Texas - Southern Intracoastal, Version 00",
    mcuCm: 6.4,
    bytes: 3136925,
    sha256:
      "5e655385c36e109983ee136b1b8406d17b13452e63be9eb0e46ecb4adbb0b34a",
    note: "NOAA's table lists 'Texas - Southern Intracoastal' twice (6.2 and 6.4 cm); the larger is used.",
  },
  {
    name: "TXLAgulf00_8301",
    title: "Texas/Louisiana - Gulf Coast offshore, Version 00",
    mcuCm: 6.6,
    bytes: 2763973,
    sha256:
      "8315992257f8aeb009a346d322832c2323fdcd62f55ed4c6b05ea69d0fff504e",
  },
  {
    name: "TXoffshr00_8301",
    title: "Texas - Gulf Coast Nearshore, Version 00",
    // A stand-in, not NOAA's figure: NOAA's table has no row for this region.
    mcuCm: 6.6,
    bytes: 1689900,
    sha256:
      "4e3aa3ed62446711ae3784a04cc570ee0d2c3411d6018bba256dda58d48d41b8",
    note: "NOAA's table has no row for this region, so its uncertainty here is a stand-in, not NOAA's figure: TXLAgulf00's 6.6 cm (Texas/Louisiana Gulf Coast offshore), the more conservative of the nearby figures (Texas - Southern Intracoastal states 6.4 cm).",
  },
  {
    name: "CAsouthn00_8301",
    title: "California - Southern California, Version 01",
    mcuCm: 7.5,
    bytes: 21645367,
    sha256:
      "377a99837e76ccb5a8041064265dffe5f0b7e078fde549c243c760e242c13a03",
  },
  {
    name: "CAsouin00_8301",
    title: "California - Southern California Inland, Version 01",
    mcuCm: 6.7,
    bytes: 1107840,
    sha256:
      "dd6ced50b92ad374bfcdf4e8b436e5e33350d1b33707f2afb501ce45bd977148",
  },
  {
    name: "CAmontby13_8301",
    title: "California -Monterey Bay to Morro Bay, Version 03",
    mcuCm: 8.0,
    bytes: 14574566,
    sha256:
      "6c1b3c900563500eb9bafb4f04e5a6deabfbdfa26e66b53f2c1510b7f3778b62",
  },
  {
    name: "CAsfbay13_8301",
    title: "California - San Francisco Bay Vicinity, Version 03",
    mcuCm: 7.7,
    bytes: 13206568,
    sha256:
      "6bc13b06b80b158058061bfa81ee1fb3c773afff34536c66d079e3ad9620ac8e",
  },
  {
    name: "CAsfdel00_8301",
    title: "California - San Francisco Bay Inland, Version 01",
    mcuCm: 6.5,
    bytes: 7239636,
    sha256:
      "81415e6d1d667697b755a31a443f5b8dfe6e1943f13834732ae2555e5ead92c9",
  },
  {
    name: "CAoregon00_8301",
    title: "California/Oregon - Coastal, Version 01",
    mcuCm: 7.8,
    bytes: 11031191,
    sha256:
      "ea099cfffc7b2ca142c24407733f5e6f47db26b2debfeb9c9e551a5ade273659",
  },
  {
    name: "ORcoain00_8301",
    title: "Oregon - Coastal Inland, Version 03",
    mcuCm: 6.5,
    bytes: 1252306,
    sha256:
      "efd0baab61d83f5ca13b1b3c8b6bc29bd5a1f110b52b0fd5cda76a35fb78af82",
  },
  {
    name: "ORcoast00_8301",
    title: "Oregon - Coastal, Version 01",
    mcuCm: 7.8,
    bytes: 13054626,
    sha256:
      "e4c58536e13aed404ddb1ca14105bf9da930e1a81e2ae94a2385dc99e1fa93e0",
  },
  {
    name: "WAcoast00_8301",
    title: "Washington - Coastal, Version 01",
    mcuCm: 7.9,
    bytes: 21853956,
    sha256:
      "5cb5d72c07fcd1f5813bbfde2f24800f2c33bef356bc7885e6f69398f2798112",
  },
  {
    name: "WAjdfin00_8301",
    title: "Washington - Strait of Juan de Fuca Inland, Version 01",
    mcuCm: 6.9,
    bytes: 156997,
    sha256:
      "ef18d794c3e97f1ae9cd5c7857a0c8abc45edd3b2d914b9473d83924ec961927",
  },
  {
    name: "WAjdfuca14_8301",
    title: "Washington - Strait of Juan de Fuca, Version 04",
    mcuCm: 7.2,
    bytes: 18548309,
    sha256:
      "423cf66850734f8437ae55291e0dd70fdcbf722267b740711fb15da4fd1618a1",
  },
  {
    name: "WApugets13_8301",
    title: "Washington - Puget Sound, Version 03",
    mcuCm: 7.1,
    bytes: 2532488,
    sha256:
      "fcc99fac0c13b1852184f0aeb788d2c8fe37754b2d716f1f25aba9793617a596",
  },
  {
    name: "WCoffsh00_8301",
    title: "Washington/Oregon/California - Offshore, Version 01",
    mcuCm: 9.1,
    bytes: 21221609,
    sha256:
      "376e686a63c8965365d541f2589568bd27759ce2ad66b009a12745c7d92ecc96",
  },
  {
    name: "AKyakutat00_8301",
    title: "Alaska - Southeast, Yakutat to Glacier Bay, Version 01",
    mcuCm: 13.2,
    bytes: 49682031,
    sha256:
      "8eb6f78ce79327e881623a8e5511dffdf578106d88e6fb46feece16c871521db",
  },
  {
    name: "AKglacier00_8301",
    title: "Alaska - Southeast, Glacier Bay to Whale Bay, Version 01",
    mcuCm: 13.2,
    bytes: 72639204,
    sha256:
      "dae15c4c8b287b0fb4c9a93cc6036fe5957e65dd36a54af050dd503e2155d965",
  },
  {
    name: "AKwhale00_8301",
    title: "Alaska - Southeast, Whale Bay to US/Canada Border, Version 01",
    mcuCm: 13.2,
    bytes: 99024240,
    sha256:
      "dad193b47d6b6c50c3b511dc8317430c21060b679792d4b2d8e6d1b3ee47edb1",
  },
];
