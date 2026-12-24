/**
 * The terms and the privacy policy, in English. They say what the service does today: change them
 * together with the code when it stores something new or sends it somewhere else. The other languages
 * are in lib/locales, keyed by these sentences.
 */
export interface LegalDocument {
  title: string;
  intro: string;
  sections: Array<{ heading: string; text: string[] }>;
}

export const LEGAL_UPDATED = "Last updated: December 24, 2026";

export const TERMS: LegalDocument = {
  title: "Terms of use",
  intro: "The short version: Electrorex is free, open source and in a test phase. It works with test money only, and it comes without guarantees.",
  sections: [
    { heading: "What Electrorex is", text: [
      "Electrorex gives a microcontroller its own wallet on Arbitrum. It is an open-source project maintained by Rodrigo Ricaldez Martinez. By creating an account or using this site, you accept these terms.",
    ] },
    { heading: "Test network only", text: [
      "Today Electrorex works only on Arbitrum Sepolia, a test network. The ETH and the tokens there are free and have no value. Do not send real money to a wallet created here.",
      "Mainnet is marked “Soon” and is not open. When it opens, these terms will be updated before real money can be used.",
    ] },
    { heading: "We keep the keys", text: [
      "The key of each board's wallet is kept by the service, encrypted. That is what lets a small board have a wallet, and it means you trust the service with those wallets.",
      "You can move what a wallet holds to any address, at any time, from its Wallet tab.",
    ] },
    { heading: "Your account", text: [
      "You choose a username and a password. There is no email, so a lost password cannot be recovered. You are responsible for what is done with your account, your boards and their secrets.",
    ] },
    { heading: "Fair use", text: [
      "Do not use Electrorex to break the law, to attack this or any other service, to send spam, or to waste the network fees that we pay. We may limit, pause or remove accounts and boards that do.",
    ] },
    { heading: "Rex and your hardware", text: [
      "Rex is an AI and can be wrong. It only proposes: nothing changes until you accept.",
      "Electrorex gives you code and a wiring guide. Building and running the machine safely is up to you: check the wiring and the code before you power real hardware, above all anything that moves, heats up or uses mains electricity.",
    ] },
    { heading: "Blockchain", text: [
      "What a wallet does on Arbitrum is public and cannot be undone. Check every address before you send.",
    ] },
    { heading: "No warranty", text: [
      "The service is provided as it is, without warranties of any kind. The contracts have not been audited. The service can be interrupted, changed or reset, and test data can be deleted.",
      "As far as the law allows, the maintainers are not liable for losses that come from using it.",
    ] },
    { heading: "Open source", text: [
      "The code is published under the MIT license at github.com/nadevrix/electrorex. These terms cover this hosted site. If you run your own copy, you are its operator.",
    ] },
    { heading: "Changes and contact", text: [
      "These terms can change as the project grows; the date above says when they last did. For questions, open an issue at github.com/nadevrix/electrorex.",
    ] },
  ],
};

export const PRIVACY: LegalDocument = {
  title: "Privacy policy",
  intro: "The short version: we ask for a username and a password, and nothing else. No email, no name, no phone, no tracking.",
  sections: [
    { heading: "What we store", text: [
      "Your username, and your password only as a salted hash: we cannot read it.",
      "Your projects and boards, their settings, and what they did: payments, orders and records.",
      "The keys of your boards' wallets and their secrets, encrypted.",
      "What you write to Rex and what it answers, so the conversation is still there when you come back.",
    ] },
    { heading: "What stays in your browser", text: [
      "Your session, the language, the network and whether motion is paused are saved in your browser's local storage. We use no cookies, no analytics and no advertising trackers.",
    ] },
    { heading: "Who else handles it", text: [
      "Cloudflare hosts the site and the server. Like any host, it sees your IP address; we use it to limit abuse and it appears in technical logs.",
      "Neon hosts the database.",
      "What you write to Rex is sent to Anthropic, the company that makes the model, to get the answer. No wallet key and no board secret is ever sent to it.",
      "We do not sell your data or share it with anyone else.",
    ] },
    { heading: "Public by nature", text: [
      "Everything a wallet does on Arbitrum is public and permanent: addresses, amounts and any data written there. Do not write personal information on the blockchain.",
    ] },
    { heading: "How long, and your choices", text: [
      "We keep your data while your account exists. Deleting a board deletes the key of its wallet. Clearing your conversation with Rex hides it; it is erased with your account.",
      "There is no button to delete an account yet. To have yours deleted, open an issue at github.com/nadevrix/electrorex and we will do it.",
      "During the test phase the database can be reset, which deletes everything.",
    ] },
    { heading: "Children", text: [
      "Electrorex is not directed at children under 13.",
    ] },
    { heading: "Changes and contact", text: [
      "If this policy changes, the date above changes with it. For questions, open an issue at github.com/nadevrix/electrorex.",
    ] },
  ],
};
