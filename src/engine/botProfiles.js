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
    lead: .86, harassInterval: 3.2, hookInterval: .7, runeLead: 8, shopInterval: .5, advanced: true,
  },
  unfair: {
    think: .035, stride: 108, dodge: .035, farmPrediction: 3, farmMargin: 1.025, farmReach: 185, denyInterval: 0,
    lead: 1, harassInterval: 2.4, hookInterval: .23, runeLead: 9, shopInterval: .25, advanced: true, elite: true,
  },
};
