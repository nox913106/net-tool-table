/** The colour of so many hours in a week, of the most a person is meant to have. */
export const heat = (hours, limit) => 'l' + (hours === 0 ? 0 : hours > limit ? 4 : hours > limit * 0.8 ? 3 : hours > limit * 0.4 ? 2 : 1);
