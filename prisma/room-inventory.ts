import { BedType, RoomCategory } from '@prisma/client';

export const roomInventory = Array.from({ length: 22 }, (_, index) => {
  const number = index + 1;
  const staff = number === 9;
  const luxTriple = [15, 16, 17, 18, 21].includes(number);
  const luxDouble = [19, 20, 22].includes(number);
  const standardDouble = number <= 7;
  return {
    number,
    floor: number <= 14 ? 1 : 2,
    category: staff ? RoomCategory.STAFF_ONLY
      : luxTriple ? RoomCategory.LUX_TRIPLE
      : luxDouble ? RoomCategory.LUX_DOUBLE
      : standardDouble ? RoomCategory.STANDARD_DOUBLE : RoomCategory.STANDARD_SINGLE,
    // Staff capacity is unspecified; zero deliberately contributes no guest beds.
    capacity: staff ? 0 : luxTriple ? 3 : luxDouble || standardDouble ? 2 : 1,
    sellable: !staff,
    // Only the three luxury doubles have a confirmed bed layout in the brief.
    bedType: luxDouble ? BedType.DOUBLE : null,
  };
});
