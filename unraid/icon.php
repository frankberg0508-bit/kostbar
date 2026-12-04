<?php
// Zeichnet das Kostbar-Icon (public/icon.svg) als PNG nach — für die dockerMan-Kachel.
// Aufruf: php unraid/icon.php /pfad/icon.png 256
$out = $argv[1] ?? __DIR__ . '/../public/icon.png';
$size = max(64, (int)($argv[2] ?? 256));
$S = $size * 4;
$k = $S / 512;

$im = imagecreatetruecolor($S, $S);
imagealphablending($im, false);
$transparent = imagecolorallocatealpha($im, 0, 0, 0, 127);
imagefilledrectangle($im, 0, 0, $S - 1, $S - 1, $transparent);
imagealphablending($im, true);
imagesavealpha($im, true);

$col = function (string $h) use ($im) {
  return imagecolorallocate($im, hexdec(substr($h, 1, 2)), hexdec(substr($h, 3, 2)), hexdec(substr($h, 5, 2)));
};
$bg     = $col('#FBF7ED');
$cream  = $col('#FFF9EC');
$gold   = $col('#E1A139');
$plate  = $col('#FFFDF7');
$green  = $col('#4E7A3D');
$light  = $col('#7B9D45');
$stem   = $col('#31562C');
$tomato = $col('#D96A2E');
$yellow = $col('#E5A638');
$dot    = $col('#769D43');

$px = fn(float $v): int => (int)round($v * $k);

$circle = function (float $cx, float $cy, float $r, int $color) use ($im, $px) {
  $d = $px(2 * $r);
  imagefilledellipse($im, $px($cx), $px($cy), $d, $d, $color);
};

$cubic = function (array $a, array $b, array $c, array $d, int $n = 160): array {
  $pts = [];
  for ($i = 0; $i <= $n; $i++) {
    $t = $i / $n;
    $u = 1 - $t;
    $pts[] = [
      $u * $u * $u * $a[0] + 3 * $u * $u * $t * $b[0] + 3 * $u * $t * $t * $c[0] + $t * $t * $t * $d[0],
      $u * $u * $u * $a[1] + 3 * $u * $u * $t * $b[1] + 3 * $u * $t * $t * $c[1] + $t * $t * $t * $d[1],
    ];
  }
  return $pts;
};

$stroke = function (array $pts, float $width, int $color) use ($im, $px) {
  $d = max(1, $px($width));
  foreach ($pts as [$x, $y]) {
    imagefilledellipse($im, (int)round($x * $px(1)), (int)round($y * $px(1)), $d, $d, $color);
  }
};

$fill = function (array $pts, int $color) use ($im, $px) {
  $flat = [];
  foreach ($pts as [$x, $y]) {
    $flat[] = (int)round($x * $px(1));
    $flat[] = (int)round($y * $px(1));
  }
  imagefilledpolygon($im, $flat, $color);
};

// 1. Grundfläche mit runden Ecken
$rx = 112;
imagefilledrectangle($im, $px($rx), 0, $px(512 - $rx), $S - 1, $bg);
imagefilledrectangle($im, 0, $px($rx), $S - 1, $px(512 - $rx), $bg);
$circle($rx, $rx, $rx, $bg);
$circle(512 - $rx, $rx, $rx, $bg);
$circle($rx, 512 - $rx, $rx, $bg);
$circle(512 - $rx, 512 - $rx, $rx, $bg);

// 2. Teller
$circle(256, 256, 192, $cream);
$circle(256, 256, 190, $gold);
$circle(256, 256, 166, $cream);

// 3. Tellerrand
$circle(256, 270, 132, $green);
$circle(256, 270, 112, $plate);

// 4. Mund
$stroke($cubic([154, 288], [184, 346], [328, 346], [358, 288]), 22, $green);

// 5. Blätter
$leaf1 = array_merge(
  $cubic([239, 245], [194, 220], [184, 164], [221, 129]),
  $cubic([221, 129], [265, 145], [283, 190], [252, 239])
);
$fill($leaf1, $green);
$leaf2 = array_merge(
  $cubic([271, 237], [321, 199], [368, 229], [369, 283]),
  $cubic([369, 283], [316, 299], [282, 275], [271, 237])
);
$fill($leaf2, $light);

// 6. Stiel
$stroke($cubic([247, 148], [249, 186], [260, 215], [282, 238]), 14, $stem);

// 7. Punkte
$circle(286, 298, 26, $tomato);
$circle(220, 306, 17, $yellow);
$circle(309, 251, 13, $dot);

// 8. herunterrechnen
$dst = imagecreatetruecolor($size, $size);
imagealphablending($dst, false);
imagefilledrectangle($dst, 0, 0, $size - 1, $size - 1, imagecolorallocatealpha($dst, 0, 0, 0, 127));
imagealphablending($dst, true);
imagesavealpha($dst, true);
imagecopyresampled($dst, $im, 0, 0, 0, 0, $size, $size, $S, $S);
imagepng($dst, $out, 9);
echo "$out\n";
