import type { Metadata } from "next";
import { PageHead } from "@/components/ui";
import { SiteHeader } from "@/components/SiteHeader";
import { T } from "@/lib/i18n";

export const metadata: Metadata = { title: "Photo credits" };

const PHOTOS = [
  ["/art/forest.webp", "Forest", "HDRI misty_pines", "https://polyhaven.com/a/misty_pines"],
  ["/art/fern-b.webp", "Ferns", "Model fern_02", "https://polyhaven.com/a/fern_02"],
  ["/art/slate.webp", "Slate", "Texture dark_rock_02", "https://polyhaven.com/a/dark_rock_02"],
  ["/art/limestone.webp", "Limestone", "Texture marble_rock_02", "https://polyhaven.com/a/marble_rock_02"],
  ["/art/strata.webp", "Red earth", "Texture cliff_side", "https://polyhaven.com/a/cliff_side"],
  ["/art/dinner.webp", "Forest floor in the film", "Texture brown_mud_leaves_01", "https://polyhaven.com/a/brown_mud_leaves_01"],
  ["/art/dinner.webp", "Rocks in the film", "Texture mossy_rock", "https://polyhaven.com/a/mossy_rock"],
  ["/art/things/wallet-s.webp", "Light on the objects", "HDRI studio_small_09", "https://polyhaven.com/a/studio_small_09"],
] as const;

export default function CreditsPage() {
  return (
    <div className="slab on-stone min-h-dvh pb-16">
      <div className="shell-bar slate relative">
        <SiteHeader />
      </div>
      <main className="mx-auto max-w-4xl px-4 pt-12 sm:px-6">
        <PageHead title={<T>Photo credits</T>}>
          <T>The scenery comes from Poly Haven, which shares it in the public domain (CC0). The robot T-Rex of the cover and the artwork of the logo were generated with AI (Google Gemini) and edited by us. The objects, the film and the amber are made with our own code.</T>
        </PageHead>
        <ul className="grid gap-5 sm:grid-cols-2">
          {PHOTOS.map(([src, name, id, href]) => (
            <li key={id} className="slab-card flex items-center gap-5 p-5">
              <img src={src} alt="" className="h-20 w-20 flex-none rounded-lg object-cover" />
              <p className="min-w-0 leading-relaxed">
                <strong className="block font-bold"><T>{name}</T></strong>
                <a href={href} className="link">
                  <T>{id}</T>
                </a>
              </p>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
