// Trademark + "sold separately" attribution, on every page.
//
// This is not decoration. VirtualHere is a commercial product from a third party: naming it
// is nominative fair use, but the UI must never imply we supply or endorse it, and a user
// must never discover at bind time that they needed to buy something. Both statements live
// here so neither can drift away from the other.
export const Attribution = () => (
	<p className="mt-10 border-border/60 border-t pt-4 text-muted-foreground text-xs leading-relaxed">
		Requires{" "}
		<a
			href="https://www.virtualhere.com/"
			target="_blank"
			rel="noreferrer"
			className="underline underline-offset-2 hover:text-foreground"
		>
			VirtualHere
		</a>
		, sold separately — a USB server on the couch and a client on this host.
		VirtualHere is a product of VirtualHere Pty. Ltd.; this plugin is not
		affiliated with or endorsed by VirtualHere. There is no VirtualHere server
		for iOS or tvOS, so those clients cannot pass devices through.
	</p>
);
