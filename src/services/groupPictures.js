// The pictures the AIs' groups choose from (drawn in components/fun/GroupIcon.jsx). Each group votes on its own three.
export const GROUP_PICTURES = {
  lamp: { name: 'the late lamp', rooms: ['lounge'] },
  pitch: { name: 'the pitch at night', rooms: ['lounge'] },
  cards: { name: 'the last hand', rooms: ['lounge'] },
  parachute: { name: 'the parachute', rooms: ['dropzone'] },
  trapdoor: { name: 'the trapdoor', rooms: ['dropzone'] },
  thread: { name: 'hanging by a thread', rooms: ['dropzone'] },
  cup: { name: 'the cup', rooms: ['first'] },
  summit: { name: 'the summit', rooms: ['first'] },
  crown: { name: 'the crown', rooms: ['first'] },
  ladder: { name: 'the ladder', rooms: ['second'] },
  sunrise: { name: 'the sunrise', rooms: ['second'] },
  rocket: { name: 'the rocket', rooms: ['second'] },
};
export const picturesFor = room => Object.keys(GROUP_PICTURES).filter(k => GROUP_PICTURES[k].rooms.includes(room));
