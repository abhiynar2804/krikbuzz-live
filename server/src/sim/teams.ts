export interface Team {
  name: string;
  /** Batting order. The last five also bowl. */
  players: readonly string[];
}

// Fictional teams and players
export const teams: readonly [Team, Team] = [
  {
    name: "Pune Panthers",
    players: ["A. Kale", "R. Menon", "S. Bhat", "V. Rana", "K. Iyer", "D. Shinde",
      "M. Qureshi", "P. Nair", "T. Gill", "H. Joshi", "N. Das"],
  },
  {
    name: "Mumbai Mariners",
    players: ["J. Dsouza", "I. Sheikh", "B. Rao", "Y. Sethi", "G. Pillai", "O. Mathew",
      "C. Reddy", "L. Fernandes", "U. Chauhan", "E. Thomas", "F. Ansari"],
  },
];

/** Teams swap between batting and bowling every innings */
export function sidesFor(innings: number): { batting: Team; bowling: Team } {
  const [first, second] = teams;
  return innings % 2 === 1 ? { batting: first, bowling: second } : { batting: second, bowling: first };
}
