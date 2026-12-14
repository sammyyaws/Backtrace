"""
Sets of half-open time ranges [start, end) in Unix seconds, stored as sorted, non-overlapping
[[start, end], ...] lists. Coverage ("which bars do we already hold") is kept this way, so a range the
provider was asked for and answered with nothing (a weekend, a holiday) still counts as covered.
"""

Range = tuple[int, int]


def normalize(ranges) -> list[list[int]]:
    """Sort and merge touching or overlapping ranges; drop empty ones."""
    items = sorted((int(a), int(b)) for a, b in ranges if int(b) > int(a))
    out: list[list[int]] = []
    for a, b in items:
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def add(ranges, start: int, end: int) -> list[list[int]]:
    return normalize([*ranges, (start, end)])


def remove(ranges, start: int, end: int) -> list[list[int]]:
    out = []
    for a, b in normalize(ranges):
        if b <= start or a >= end:
            out.append([a, b])
            continue
        if a < start:
            out.append([a, start])
        if b > end:
            out.append([end, b])
    return out


def missing(start: int, end: int, ranges) -> list[list[int]]:
    """Parts of [start, end) not in `ranges`, oldest first."""
    out = []
    cursor = start
    for a, b in normalize(ranges):
        if b <= cursor:
            continue
        if a >= end:
            break
        if a > cursor:
            out.append([cursor, min(a, end)])
        cursor = max(cursor, b)
        if cursor >= end:
            break
    if cursor < end:
        out.append([cursor, end])
    return out


def covers(ranges, start: int, end: int) -> bool:
    return not missing(start, end, ranges)


def total(ranges) -> int:
    return sum(b - a for a, b in normalize(ranges))


def bounds(ranges) -> tuple[int | None, int | None]:
    norm = normalize(ranges)
    return (norm[0][0], norm[-1][1]) if norm else (None, None)


def internal_gaps(ranges) -> list[list[int]]:
    """Holes between the first and last covered times."""
    norm = normalize(ranges)
    return [[norm[i][1], norm[i + 1][0]] for i in range(len(norm) - 1)]


def split(start: int, end: int, size: int) -> list[list[int]]:
    """Cut [start, end) into pieces of at most `size` seconds, newest first."""
    out = []
    b = end
    while b > start:
        a = max(start, b - size)
        out.append([a, b])
        b = a
    return out
