export default {
  rules: [
    {"entry":"frames","from":"frames/src/frameAccuracy.ts","group":"frames.accuracy"},
    {"entry":"frames","from":"frames/src/pointAccuracy.ts","group":"frames.accuracy"},
    {"entry":"frames","from":"frames/src/orientationSigma.ts","group":"frames.accuracy"},
  ],
  overrides: {
    "frames:Precision": "frames.accuracy",
  },
};
