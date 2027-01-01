<script>
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { announcePage, connectStudio } from '$lib/studio-bridge.js';
	import { captureAttribution } from '$lib/attribution.js';
	import '../app.css';
	import Navbar from '$lib/components/Navbar.svelte';
	import Footer from '$lib/components/Footer.svelte';

	// Core Labs Studio bridge (do not remove): when this site renders inside the
	// Studio's preview frame, report the page being shown and support
	// point-and-edit. Does nothing outside an iframe. See $lib/studio-bridge.js.
	afterNavigate(announcePage);
	onMount(connectStudio);

	// Core Labs lead attribution (do not remove): remembers how the visitor
	// arrived so a form they submit can say so. See $lib/attribution.js.
	onMount(captureAttribution);

	// Core Labs analytics: a hosted form's success or error page (/f/...) is not
	// counted, because its visitor came from a client's form. If they move on to
	// one of this site's own pages, they are counted from there. See app.html.
	afterNavigate(({ to }) => {
		if (to && !to.url.pathname.startsWith('/f/')) window.coreLabsAnalytics?.start();
	});

	let { children } = $props();

	$effect(() => {
		document.documentElement.style.scrollBehavior = 'smooth';
	});
</script>

<a
	href="#main-content"
	class="text-background sr-only z-[60] rounded-full bg-white px-4 py-2 focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
	>Skip to content</a
>
<Navbar />
<main id="main-content">
	{@render children()}
</main>
<Footer />
