## Contributing

[fork]: https://github.com/Optum/openid-client-server/fork
[pr]: https://github.com/Optum/openid-client-server/compare

:+1::tada: First off, thanks for taking the time to contribute! :tada::+1: 

We're thrilled that you'd like to contribute to this project. Your support of this project directly contributes the mission of Optum and UHG to help people live healthier lives and to help make the health system work better for everyone.

Please note that this project is released with a [Contributor Code of Conduct](CODE_OF_CONDUCT.md). By participating in this project you agree to abide by its terms.  Please review our [Contributor License Agreement ("CLA")](../docs/INDIVIDUAL_CONTRIBUTOR_LICENSE.md) prior to submitting changes to the project.

> :bulb:  The first time you open a pull request in this repository, you will see a comment on your PR with a link that will allow you to sign our Contributor License Agreement (CLA) if necessary.

### Pull Requests

The process described here has several goals:

- Maintain _openid-client-server_'s quality
- Fix problems that are important to users
- Engage the community in working toward the best possible _openid-client-server_
- Enable a sustainable system for _openid-client-server_'s maintainers to review contributions

Please follow these steps to have your contribution considered by the maintainers:

1. [Fork][fork] and clone the repository
1. Make your change
3. Push to your fork and [submit a pull request](https://help.github.com/en/articles/creating-a-pull-request)
1. Follow all instructions in [the template](PULL_REQUEST_TEMPLATE.md)
1. Follow the [styleguides](#styleguides)
1. After you submit your pull request, verify that all [status checks](https://help.github.com/articles/about-status-checks/) are passing.
1. The first time you open a pull request in this repository, you will see a comment on your PR with a link that will allow you to sign our Contributor License Agreement (CLA) if necessary.
> :bulb: The link will take you to a page that allows you to view our CLA.  You will need to click the `Sign in with GitHub to agree button` and authorize the cla-assistant application to access the email addresses associated with your GitHub account.  Agreeing to the CLA is also considered to be an attestation that you either wrote or have the rights to contribute the code.  All committers to the PR branch will be required to sign the CLA, but you will only need to sign once.  This CLA applies to all repositories in the Optum org.

### What to expect next

We make every effort to perform an initial review of all PRs within 1 business day.  While the prerequisites above must be satisfied prior to having your pull request approved, the reviewer(s) may ask you to complete additional design work, tests, or other changes before your pull request can be ultimately accepted.  

Here are a few things you can do that will increase the likelihood of your pull request being accepted:

- Keep your change as focused as possible. If there are multiple changes you would like to make that are not dependent upon each other, consider submitting them as separate pull requests.
- Write a [good commit message](#git-commit-messages).

Work in Progress pull request are also welcome to get feedback early on, or if there is something blocked you.

## Styleguides

### Git Commit Messages

* Use the present tense ("Add feature" not "Added feature")
* Use the imperative mood ("Move cursor to..." not "Moves cursor to...")
* Limit the first line to 72 characters or less
* Reference issues and pull requests liberally after the first line
* Consider starting the commit message with an applicable emoji:
    * :art: `:art:` when improving the format/structure of the code
    * :racehorse: `:racehorse:` when improving performance
    * :non-potable_water: `:non-potable_water:` when plugging memory leaks
    * :memo: `:memo:` when writing docs
    * :penguin: `:penguin:` when fixing something on Linux
    * :apple: `:apple:` when fixing something on macOS
    * :checkered_flag: `:checkered_flag:` when fixing something on Windows
    * :bug: `:bug:` when fixing a bug
    * :fire: `:fire:` when removing code or files
    * :green_heart: `:green_heart:` when fixing the CI build
    * :white_check_mark: `:white_check_mark:` when adding tests
    * :lock: `:lock:` when dealing with security
    * :arrow_up: `:arrow_up:` when upgrading dependencies
    * :arrow_down: `:arrow_down:` when downgrading dependencies
    * :shirt: `:shirt:` when removing linter warnings

### TypeScript and validation

Use Node.js 26 and Yarn 4.19.0. Run the [development checks](../readme.md#development) before submitting changes. Run `yarn lint` to format the library with Prettier. Pull requests also build the examples and install the packed library in a clean consumer directory.

## Dependency updates

Dependabot checks the root and all three example projects weekly. It groups routine npm patches and minor updates together, batches major upgrades separately and groups GitHub Actions upgrades. The routine PR limits are two for npm and one for Actions. Security updates have separate groups. Each project has its own Yarn lockfile. Run `yarn install --immutable` in each affected directory to check the committed lockfiles.

## Publishing a release

### One-time setup

Configure a GitHub Actions trusted publisher in the npm settings for `@optum/openid-client-server`. Enter owner `Optum`, repository `openid-client-server` and workflow filename `npm-publish.yml`. Leave the environment blank to match the workflow. Grant staging only, with direct publishing and dist-tag management disabled. Enable two-factor authentication (2FA) on the approving maintainer's npm account.

Select **Require two-factor authentication and disallow tokens** in the package publishing settings. Once trusted staging works, revoke the previous publishing token and remove the repository's `NPM_TOKEN` secret. The workflow uses GitHub OIDC. See [npm trusted publishers](https://docs.npmjs.com/trusted-publishers/).

### Each release

1. Merge the reviewed version change and migration notes. Test authentication with the target providers and confirm the version in `package.json`.
2. Publish a stable GitHub release against the reviewed commit using the exact tag `v<version>`, for example `v1.2.0`. Drafts and prereleases do not stage a package.
3. Check the [release workflow](workflows/npm-publish.yml). It verifies the tag, tests the code, builds the examples and installs the tarball in a clean directory. The staging job submits that same artifact with `npm stage publish`.
4. On npm, open **Staged Packages** and verify the package name, version and contents against the reviewed artifact. Approve with 2FA to make the package public. For CLI approval, run `npm stage approve <stage-id>`. Reject an unexpected artifact and investigate before retrying. See [npm staged publishing](https://docs.npmjs.com/staged-publishing/).
5. Run `npm view @optum/openid-client-server dist-tags --registry=https://registry.npmjs.org` and confirm that `latest` points to the approved version.

### Retrying staging after a repository metadata correction

After merging the correction, open **Actions → Node.js Package → Run workflow**. Select `master` and enter the existing stable release tag. The retry compares the library source, build configuration, lockfile and package fields other than `repository` with the tag. Provenance points to the corrected commit on `master`. Review the staged package and approve with 2FA as usual.

## Resources

- [How to Contribute to Open Source](https://opensource.guide/how-to-contribute/)
- [Using Pull Requests](https://help.github.com/articles/about-pull-requests/)
- [GitHub Help](https://help.github.com)
