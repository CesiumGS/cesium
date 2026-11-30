export default {
  rules: [
    {"entry":"time","from":"time/src/sun.ts","group":"time.sun-moon"},
    {"entry":"time","from":"time/src/moon.ts","group":"time.sun-moon"},
    {"entry":"time","from":"time/src/celestial.ts","group":"time.sun-moon"},
    {"entry":"time","from":"time/src/erfa/","group":"time.sun-moon"},
  ],
};
