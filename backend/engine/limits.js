// How much anyone can type, in characters. The app's boxes and the server's
// checks both read this list, so they can never disagree.

export const LIMITS = {
  message: 2000, name: 120, callName: 40, relation: 40, place: 80, work: 120, relationship: 40, focus: 60, about: 500,
  memory: 200, feedback: 1000, issue: 1500, contact: 200, email: 200, password: 200, check: 60,
};
