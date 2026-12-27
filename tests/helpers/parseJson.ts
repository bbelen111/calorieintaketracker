/** Text the code under test wrote, read as the shape a test expects. */
export const parseJson = <T>(text: string): T => JSON.parse(text) as T;
