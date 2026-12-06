/*
descriptions of the theme selector's pictures, written by looking at each
image in public/img/themes. read by screen readers after the theme's name.
caricatures of real people are described by appearance only.
if a theme isn't listed here, a generic description is used instead.
*/
export type ThemeImageText = {
	/** the round picture next to the theme's name */
	icon: string,
	/** the faded scene behind the theme's name */
	banner: string,
};

const themeImages:Record<string, ThemeImageText> = {
	action: {
		icon: "A cartoon boy with short dark hair and brown skin, smiling, in an orange jacket.",
		banner: "A street basketball court. A boy in an orange cap plays a red electric guitar while a girl and a boy in a grey beanie lean in behind him.",
	},
	akon: {
		icon: "A cartoon man with dark skin, a short beard and an earring, wearing a black suit and tie.",
		banner: "A stage with blue lights. A man in a pinstripe suit stands next to a DJ in an orange cap playing at turntables.",
	},
	animal: {
		icon: "A grey cartoon rabbit with long ears and a red shirt.",
		banner: "A quiet misty forest with tall bare trees and a small tan rabbit standing in the middle.",
	},
	anime: {
		icon: "An anime-style girl with short brown hair in a sailor school uniform.",
		banner: "Two anime-style girls sitting at a table by a sunny window; one with long dark hair in a pink top, one with short brown hair in a school uniform.",
	},
	ben10: {
		icon: "A cartoon boy with brown hair and green eyes in a green and white jacket.",
		banner: "At night, a boy in a green and white jacket stands in a campsite in front of a large motorhome and trees.",
	},
	bunny: {
		icon: "A white cartoon rabbit with long whiskers, a pink nose and a huge grin.",
		banner: "A grinning white rabbit sits behind a stack of cardboard boxes under a sign reading GoAnimate Complaints Department, while a dog and a small bird hold up a sign reading More Actions Protest Group.",
	},
	cctoonadventure: {
		icon: "A cartoon girl with long brown hair and a dark red headband.",
		banner: "A dark town street at dusk with two cartoon characters tumbling upside down through the air.",
	},
	chibi: {
		icon: "A chibi-style girl with big blue eyes, wearing a red and white knitted hat.",
		banner: "Two chibi-style kids under pink blossom trees with a city behind them: a boy in a green flat cap and a girl in a green and white knitted hat.",
	},
	chowder: {
		icon: "A round purple cartoon creature wearing a big purple chef's hat.",
		banner: "Inside a cluttered kitchen shop, a tall blue chef with a big white moustache holds out a plate of green food next to a small purple creature in a chef's hat.",
	},
	christmas: {
		icon: "Santa Claus with a white beard, red hat and red suit, carrying a sack.",
		banner: "A snowy village. A grumpy snowman in a top hat with a carrot nose stands next to a boy in a blue coat holding a wrapped present.",
	},
	custom: {
		icon: "A cartoon man with brown hair and glasses, wearing a brown jacket and red tie.",
		banner: "Three cartoon adults standing in a bakery shop: a woman in a blue top, a man with glasses and a red tie, and a man in a red hoodie.",
	},
	domo: {
		icon: "A brown, furry, box-shaped creature with a wide open mouth full of jagged teeth.",
		banner: "Green rolling hills with the word Domo in the sky. The brown furry Domo creature stands near a pond, and a grey rabbit stands by a tree.",
	},
	fullenergy: {
		icon: "A pink cartoon character shaped like a magazine, with sleepy eyes, a wide smile and an orange tuft on top.",
		banner: "A sunny trailer park with palm trees: a man in a plaid shirt and cowboy hat, a girl in a cowboy hat, a paddling pool and a camper van.",
	},
	monkeytalk: {
		icon: "A white cartoon monkey wearing a blue and white beanie and a blue bow tie.",
		banner: "A magician's assistant in a red dress and bunny ears waves a wand over a sparkling magic box decorated with moons and stars, with a small white monkey beside her.",
	},
	monstermsh: {
		icon: "A green, flat-headed monster with stitches, on a pink background.",
		banner: "A cartoon vampire in a black cape and a big green flat-headed monster in a pink top, both throwing their arms up in a spooky castle room.",
	},
	ninja: {
		icon: "An anime-style boy with spiky blond hair in an orange outfit, with a sword on his back.",
		banner: "Inside a Japanese room with paper walls, a ninja girl with long dark hair and a face mask stands next to a paper lantern.",
	},
	ninjaanime: {
		icon: "A ninja in a black hood and mask, with only the eyes showing.",
		banner: "A wooden bridge in a sunny Japanese village. A man in a wide straw hat and a dark kimono stands at the end of it.",
	},
	politic: {
		icon: "A cartoon caricature of a grinning older man with grey hair, in a suit, making a fist.",
		banner: "A cartoon politician speaking at a podium with a presidential seal, between flags and big spotlights, in front of a picture of the White House.",
	},
	politics2: {
		icon: "A cartoon caricature of a smiling man with short dark hair and dark skin, in a suit and red tie.",
		banner: "Two cartoon politicians in suits standing at debate podiums, both looking angry.",
	},
	retro: {
		icon: "A blue, boxy, old-fashioned robot with round eyes and smoke coming from its antenna.",
		banner: "On a wooden stage under a spotlight, a blue boxy robot stands next to a man with glasses who looks at it closely.",
	},
	sf: {
		icon: "A martial artist with long blond hair and a red outfit, looking serious.",
		banner: "Under a Street Fighter logo, two martial artists, one in white and one in blue, fight in front of a Japanese castle at sunset.",
	},
	space: {
		icon: "A soldier in a teal space armour helmet with a gold visor.",
		banner: "An alien planet with two moons and rocky towers. A spaceship flies overhead while a small soldier in teal armour stands below.",
	},
	spacecitizen: {
		icon: "A figure in a white and grey space helmet with a blue visor.",
		banner: "A figure in white space armour and a blue-visored helmet salutes, with a pale moon landscape behind.",
	},
	startrek: {
		icon: "A cartoon man with short black hair, pointed ears and raised eyebrows, in a blue uniform.",
		banner: "Under a Star Trek logo, three cartoon crew members in yellow, red and gold uniforms on a starship bridge full of control panels.",
	},
	stick: {
		icon: "A black stick figure with a round head, scratching its head.",
		banner: "A simple line drawing of a stick figure in a room with a lamp, a framed picture and a tall blue wardrobe.",
	},
	street: {
		icon: "An elderly cartoon woman with curly grey hair and a purple top, looking grumpy.",
		banner: "A rock band on a round orange stage: an old woman and a young man on guitars, a drummer and a keyboard player.",
	},
	toonadv: {
		icon: "A cartoon girl with huge green eyes, short black hair and a green outfit.",
		banner: "Three little cartoon girls with huge eyes in pink, blue and green, flying through outer space past a satellite and planets.",
	},
	underdog: {
		icon: "A cartoon dog with a big black nose and floppy black ears, wearing a blue cape.",
		banner: "A cartoon superhero dog in a red suit and blue cape flies through a blue sky over a colourful city.",
	},
	vietnam: {
		icon: "A cartoon soldier with a beard, wearing a green beret with a badge and a green uniform.",
		banner: "A dim, blurry jungle scene with a bearded soldier in a beret holding a rifle.",
	},
	willie: {
		icon: "An older cartoon man with long grey hair, a beard and a red bandana, carrying a guitar.",
		banner: "Inside a western-style bar with a pool table and stools, an old man in a red bandana with a guitar, and another man standing by the wall.",
	},
};

/**
 * returns descriptions for a theme's pictures
 * @param id theme id
 * @param name theme name, used if the theme has no written description
 */
export function themeImageText(id:string, name:string): ThemeImageText {
	return themeImages[id] ?? {
		icon: `${name} theme icon.`,
		banner: `${name} theme picture.`,
	};
}
