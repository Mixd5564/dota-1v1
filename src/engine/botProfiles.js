export const BOT_PROFILES = {
  easy: {
    think: .47, stride: 34, dodge: Infinity, farmPrediction: 0, farmMargin: 1.42, farmReach: 34, denyInterval: 10,
    lead: 0, harassInterval: 5, hookInterval: 4, runeLead: 0, shopInterval: 2,
  },
  medium: {
    think: .18, stride: 55, dodge: .2, farmPrediction: 1, farmMargin: 1, farmReach: 110, denyInterval: 2.8,
    lead: .55, harassInterval: 4, hookInterval: 1.8, runeLead: 6, shopInterval: 1.1,
  },
  hard: {
    think: .09, stride: 91, dodge: .09, farmPrediction: 2, farmMargin: 1, farmReach: 135, denyInterval: 0,
    lead: .86, harassInterval: 2.35, hookInterval: .55, runeLead: 10, shopInterval: .5, advanced: true,
  },
  unfair: {
    think: .065, stride: 108, dodge: .065, farmPrediction: 3, farmMargin: 1.025, farmReach: 185, denyInterval: 0,
    lead: 1, harassInterval: 1.8, hookInterval: .23, runeLead: 11, shopInterval: .25, advanced: true, elite: true,
  },
};
