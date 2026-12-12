package envelope

import "testing"

func FuzzParseReplyFragment(f *testing.F) {
	for _, s := range fragmentSeeds(f) {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		fuzzParseReplyFragmentOne(t, s)
	})
}

// FuzzParseLink exercises ParseLink with links built from the fragment
// vectors.
//
// Parameters:
//   - f: the fuzz test handle used to register seeds and the fuzz target.
func FuzzParseLink(f *testing.F) {
	for _, s := range linkSeeds(f) {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, s string) {
		fuzzParseLinkOne(t, s)
	})
}
