// The code that measures a file and the code that sends it are fetched with the first file, not with the form.
// A test counts the turns it waits, so both are read here, ahead of it: a read from disk in the middle is not a turn it can count.
import '../src/files/measure';
import '../src/files/upload';
