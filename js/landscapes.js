/* GeoBee Quest — the landscapes he can see on the real-Earth globe.
 *
 * TYPES: the six kinds of land, each with how it looks from space, so he
 *        learns to read the picture (tan = desert, dark green = rainforest…).
 * REGIONS: [name, type, [[lat, lon, radius°], …], note]. A long range like
 *        the Andes is a chain of circles. A tap within any circle counts as
 *        "on" it in the Landscape hunt; the first circle is where the label sits
 *        (unless `at` is given).
 * Notes are short, early-reader sentences. Keep them true and simple.
 */
window.GEO_LANDSCAPES = (function () {
  const TYPES = {
    desert: { i: "🏜️", name: "Desert", color: "#e9a24b", looks: "tan or orange",
      about: "A desert gets very little rain. Few plants can grow, so from space it looks tan or orange." },
    rainforest: { i: "🌴", name: "Rainforest", color: "#2f9e57", looks: "dark green",
      about: "A rainforest is warm and wet all year. Its trees grow so thick that from space it looks dark green." },
    mountains: { i: "⛰️", name: "Mountains", color: "#9a7b62", looks: "wrinkly, with snowy tops",
      about: "Mountains are land pushed up high. From space they look wrinkly, and the tallest tops are white with snow." },
    ice: { i: "🧊", name: "Ice sheet", color: "#7fc4ea", looks: "bright white",
      about: "An ice sheet is land buried under thick ice all year long. From space it looks bright white." },
    grassland: { i: "🌾", name: "Grassland", color: "#c4b23a", looks: "light green or yellow",
      about: "A grassland is wide, open land covered in grass, with few trees. From space it looks light green or yellow." },
    taiga: { i: "🌲", name: "Cold forest", color: "#5f8f6a", looks: "dusty green",
      about: "A cold forest, called the taiga, is full of evergreen trees like pines and spruces. It grows in the cold far north." },
  };
  const R = (name, type, pts, note, at) => ({ name, type, pts, note, at: at || pts[0] });
  const REGIONS = [
    R("Sahara Desert", "desert", [[23, 12, 13], [20, -5, 8], [24, 28, 7]], "The biggest hot desert in the world. It covers much of North Africa."),
    R("Arabian Desert", "desert", [[22, 47, 8]], "A huge desert that covers most of the Arabian Peninsula."),
    R("Gobi Desert", "desert", [[43, 105, 7]], "A cold desert in Mongolia and China. Its winters are freezing."),
    R("Kalahari Desert", "desert", [[-23, 22, 6]], "A sandy, dry land in southern Africa."),
    R("Australian Outback", "desert", [[-25, 130, 9], [-27, 138, 6]], "The dry, red middle of Australia. Uluru, a giant red rock, stands here."),
    R("Atacama Desert", "desert", [[-24, -69.3, 4]], "One of the driest places on Earth, in northern Chile."),
    R("Amazon Rainforest", "rainforest", [[-4, -62, 9], [-5, -53, 6], [-8, -70, 5]], "The biggest rainforest in the world. The Amazon River flows through it."),
    R("Congo Rainforest", "rainforest", [[0, 20, 6], [-2, 25, 5]], "The second-biggest rainforest, in the middle of Africa. Gorillas live here."),
    R("Borneo Rainforest", "rainforest", [[0.5, 114, 4.5]], "A rainforest island shared by three countries. Orangutans live in its trees."),
    R("Himalayas", "mountains", [[28.5, 85, 4], [30, 80, 3], [28, 91, 3]], "The highest mountains on Earth. Mount Everest is here."),
    R("Tibetan Plateau", "mountains", [[33, 88, 5]], "The highest big flat land on Earth, just north of the Himalayas. People call it the Roof of the World."),
    R("Andes Mountains", "mountains", [[-20, -68, 4], [5, -75, 3.5], [-10, -76, 4], [-32, -70, 3.5], [-45, -72, 3.5]], "The longest mountain range on land. It runs down the west side of South America."),
    R("Rocky Mountains", "mountains", [[44, -110, 4], [53, -119, 4], [39, -106, 4], [34, -106, 3]], "The Rockies run down western North America, from Canada to New Mexico."),
    R("Alps", "mountains", [[46.5, 10, 2.8]], "Snowy mountains in Europe. Switzerland and Austria sit in them."),
    R("Greenland Ice Sheet", "ice", [[73, -40, 9], [66, -43, 5]], "Most of Greenland is buried under thick ice."),
    R("Antarctica", "ice", [[-82, 30, 14], [-78, -100, 10], [-75, 120, 10]], "The coldest continent. Almost all of it is covered in ice.", [-80, 30]),
    R("Great Plains", "grassland", [[40, -100, 6], [48, -103, 4]], "Flat, grassy land in the middle of the U.S. and Canada. Farmers grow wheat here."),
    R("Pampas", "grassland", [[-35, -62, 5]], "Grassy plains in Argentina, where cowboys called gauchos ride."),
    R("Serengeti", "grassland", [[-2.5, 35, 3.5]], "A savanna, grass with a few trees, in Tanzania. Lions, zebras and wildebeest live here."),
    R("Eurasian Steppe", "grassland", [[48, 65, 8], [47, 50, 5]], "A huge grassland that stretches across Kazakhstan and southern Russia."),
    R("Siberian Taiga", "taiga", [[60, 100, 10], [62, 80, 7], [60, 125, 7]], "One of the biggest forests on Earth, full of evergreen trees, across Russia."),
    R("Canadian Taiga", "taiga", [[55, -95, 8], [56, -75, 5]], "A giant cold forest across Canada, dotted with lakes."),
  ];
  return { TYPES, REGIONS };
})();
